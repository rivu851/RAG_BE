/** Case, punctuation and spacing do not make a different question. */
export const questionKey = (question) =>
  (question.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [question.trim()]).join(' ').slice(0, 500);
