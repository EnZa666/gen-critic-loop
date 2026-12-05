import { z } from 'zod';

export const CriticVerdictSchema = z
  .object({
    validationPassed: z.boolean(),
    score: z.number().min(0).max(100),
    remediationDirectives: z
      .array(z.string())
      .describe(
        'Explicit structural adjustments the Generator must apply on the next loop iteration.',
      ),
  })
  .refine(
    (v) => v.validationPassed || v.remediationDirectives.length > 0,
    { message: 'A failed verdict must include at least one remediation directive.' },
  );

export type CriticVerdict = z.infer<typeof CriticVerdictSchema>;
