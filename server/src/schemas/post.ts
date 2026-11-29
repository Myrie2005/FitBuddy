import { z } from 'zod';

export const createPostSchema = z
  .object({
    caption: z.string().trim().max(1000).nullable().optional(),
    imageUrl: z.string().max(2_500_000).nullable().optional(),
  })
  .refine(
    (data) => Boolean((data.caption && data.caption.length > 0) || data.imageUrl),
    'יש להוסיף טקסט או תמונה לפוסט',
  );