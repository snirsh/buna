import { z } from "zod";

/** "02", "06b", "20", or a word key such as "syllabus". */
export const planKeySchema = z
  .string()
  .regex(
    /^(?:\d{2}[a-z]?|[a-z][a-z0-9-]{0,39})$/,
    "Use a two-digit plan number such as 07 or 06b, or a lowercase word key.",
  );

export const homeworkItemIdPattern =
  /^hw:(?:\d{2}[a-z]?|[a-z][a-z0-9-]{0,39}):[0-9a-f]{10}(?:-[2-9]|-[1-9]\d+)?$/;
export const homeworkItemIdSchema = z.string().regex(homeworkItemIdPattern);
