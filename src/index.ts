import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as dotenv from 'dotenv';
import { ForgeGatewayError, GatewayConfigLoader } from 'llm-gateway';
import type { GatewayTelemetry } from 'llm-gateway';
import { CriticVerdictSchema } from './schemas.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

dotenv.config({ path: resolve(__dirname, '..', '.env') });

if (!process.env['API_KEY'] && !process.env['BASE_URL']) {
  console.error('Error: API_KEY and BASE_URL are not set. Copy .env.example to .env and fill in your values.');
  process.exit(1);
}

const MAX_ROUNDS = 5;
const SESSION_STATE_PATH = resolve(process.cwd(), 'session-state.md');

function parseArgs(): {
  targetRole: string;
  rawExperience: string;
  agentsFile: string;
  generatorAgent: string;
  criticAgent: string;
} {
  const args = process.argv.slice(2);
  let targetRole = 'Senior Software Engineer';
  let rawExperience = [
    '- Led a team of 5 engineers to deliver a new product feature on time',
    '- Reduced page load times by optimizing slow database queries',
    '- Wrote unit tests and documentation for backend microservices',
  ].join('\n');
  let agentsFile = resolve(__dirname, '..', 'agents.json');
  let generatorAgent = 'cv-generator';
  let criticAgent = 'cv-critic';

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--target-role' && args[i + 1] !== undefined) targetRole = args[++i];
    else if (args[i] === '--raw-experience' && args[i + 1] !== undefined) rawExperience = args[++i];
    else if (args[i] === '--raw-experience-file' && args[i + 1] !== undefined) {
      rawExperience = readFileSync(resolve(process.cwd(), args[++i]), 'utf-8');
    } else if (args[i] === '--agents-file' && args[i + 1] !== undefined) {
      agentsFile = resolve(process.cwd(), args[++i]);
    } else if (args[i] === '--generator-agent' && args[i + 1] !== undefined) generatorAgent = args[++i];
    else if (args[i] === '--critic-agent' && args[i + 1] !== undefined) criticAgent = args[++i];
  }
  return { targetRole, rawExperience, agentsFile, generatorAgent, criticAgent };
}

interface TelemetryAccumulator {
  totalInputTokens: number;
  totalOutputTokens: number;
  totalDurationMs: number;
  callCount: number;
}

function accumulateTelemetry(acc: TelemetryAccumulator, t: GatewayTelemetry): void {
  acc.totalInputTokens += t.tokensConsumedInput;
  acc.totalOutputTokens += t.tokensConsumedOutput;
  acc.totalDurationMs += t.executionDurationMs;
  acc.callCount++;
}

function writeSessionBlock(
  round: number,
  status: 'PASS' | 'FAIL' | 'TIMEOUT',
  score: number,
  validationPassed: boolean,
  remediationDirectives: string[],
  draft: string,
  acc: TelemetryAccumulator,
): void {
  const ts = new Date().toISOString();
  const directives =
    remediationDirectives.length > 0
      ? remediationDirectives.map((d, i) => `  ${i + 1}. ${d}`).join('\n')
      : '  (none)';
  const raw = draft.length > 500 ? draft.slice(0, 500) + '\n[truncated…]' : draft;
  // Backticks inside the fence would close it early and corrupt the log
  const excerpt = raw.replace(/`{3,}/g, "'''");

  const block = [
    '',
    `## Round ${round} — ${ts} — ${status}`,
    '',
    `**Score:** ${score}/100  |  **Validation:** ${validationPassed ? 'PASSED' : 'FAILED'}`,
    '',
    '**Remediation Directives:**',
    directives,
    '',
    '**Draft (excerpt):**',
    '```',
    excerpt,
    '```',
    '',
    `**Running Telemetry:** ${acc.totalInputTokens} in / ${acc.totalOutputTokens} out / ${acc.totalDurationMs}ms / ${acc.callCount} calls`,
    '',
  ].join('\n');

  // Synchronous write — prevents I/O races with async network calls
  appendFileSync(SESSION_STATE_PATH, block);
}

async function writeFinalOutput(draft: string, round: number, score: number): Promise<string> {
  const outputPath = resolve(process.cwd(), `output-${Date.now()}.md`);
  const content = [
    '# Final Output',
    '',
    `Generated at round ${round} with score ${score}/100.`,
    '',
    '---',
    '',
    draft,
  ].join('\n');
  await writeFile(outputPath, content, 'utf-8');
  return outputPath;
}

async function main(): Promise<void> {
  const { targetRole, rawExperience, agentsFile, generatorAgent, criticAgent } = parseArgs();

  console.log('Gen-Critic Loop Harness');
  console.log('=======================');
  console.log(`Target Role : ${targetRole}`);
  console.log(`Agents file : ${agentsFile}`);
  console.log(`Max Rounds  : ${MAX_ROUNDS}\n`);

  const sessionStart = new Date().toISOString();
  const safeTargetRole = targetRole.replace(/\r?\n/g, ' ');
  writeFileSync(SESSION_STATE_PATH, `# Gen-Critic Loop Session\n\nStarted: ${sessionStart}\nTarget Role: ${safeTargetRole}\n`);

  const loader = await GatewayConfigLoader.fromFile(agentsFile);
  const generator = loader.get(generatorAgent);
  const critic = loader.get(criticAgent);

  const acc: TelemetryAccumulator = {
    totalInputTokens: 0,
    totalOutputTokens: 0,
    totalDurationMs: 0,
    callCount: 0,
  };

  let remediationContext = 'None. First iteration.';
  let bestDraft = '';
  let bestScore = -1;
  let bestRound = 1;

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    console.log(`Round ${round}/${MAX_ROUNDS}…`);

    const genResult = await generator.executeTextTask({
      target_role: targetRole,
      raw_experience: rawExperience,
      remediation_context: remediationContext,
    });
    accumulateTelemetry(acc, genResult.telemetry);
    const generatedText = genResult.data;
    console.log(
      `  Generator : ${genResult.telemetry.tokensConsumedOutput} tokens out, ${genResult.telemetry.executionDurationMs}ms`,
    );

    const criticInstruction = [
      `Evaluate the following generated content for the target: <target>${safeTargetRole}</target>`,
      '',
      'Generated Content:',
      generatedText,
    ].join('\n');

    const criticResult = await critic.executeStructuredTask(
      criticInstruction,
      CriticVerdictSchema,
    );
    accumulateTelemetry(acc, criticResult.telemetry);
    const verdict = criticResult.data;
    console.log(
      `  Critic    : score=${verdict.score}, passed=${verdict.validationPassed}, ${criticResult.telemetry.executionDurationMs}ms`,
    );

    if (verdict.score > bestScore) {
      bestScore = verdict.score;
      bestDraft = generatedText;
      bestRound = round;
    }

    const isLastRound = round === MAX_ROUNDS;
    const status = verdict.validationPassed ? 'PASS' : isLastRound ? 'TIMEOUT' : 'FAIL';

    writeSessionBlock(
      round,
      status,
      verdict.score,
      verdict.validationPassed,
      verdict.remediationDirectives,
      generatedText,
      acc,
    );

    if (verdict.validationPassed || isLastRound) {
      if (verdict.validationPassed) {
        console.log(`\n✓  Validation passed at round ${round}.`);
      } else {
        console.warn(
          `\n⚠  Round ceiling reached without passing. Saving best draft (round ${bestRound}, score ${bestScore}).`,
        );
      }
      const saveDraft = verdict.validationPassed ? generatedText : bestDraft;
      const saveRound = verdict.validationPassed ? round : bestRound;
      const saveScore = verdict.validationPassed ? verdict.score : bestScore;
      const out = await writeFinalOutput(saveDraft, saveRound, saveScore);
      console.log(`Final output → ${out}`);
      break;
    }

    remediationContext =
      verdict.remediationDirectives.length > 0
        ? verdict.remediationDirectives.join('\n')
        : 'None.';
  }

  console.log(`\nSession state → ${SESSION_STATE_PATH}`);
  console.log(
    `Total telemetry : ${acc.totalInputTokens} in / ${acc.totalOutputTokens} out / ${acc.totalDurationMs}ms / ${acc.callCount} calls`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    if (err instanceof ForgeGatewayError) {
      console.error(`Gateway error [${err.errorCode}]: ${err.message}`);
    } else {
      console.error('Fatal:', err);
    }
    process.exit(1);
  });
}
