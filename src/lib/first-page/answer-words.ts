/** Another model's words as plain text: its links and marks are never live. */
export const answerWords = (text: string): string => text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`#]+/g, "");
