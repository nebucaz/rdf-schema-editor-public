/** One `rse:aiAssist` blank node read off a subject (ai-writer STORY-005; generalized to any
 *  subject, not just a concept, in STORY-001). */
export interface AiAssistMark {
	field: string;
	lang: string;
	provider: string;
	at: string;
}

/** Whether `field`/`lang` on `subject` carries an unreviewed AI-assist mark. */
export function isAiAssisted(subject: Pick<{ aiAssistMarks?: AiAssistMark[] }, 'aiAssistMarks'>, field: string, lang: string): boolean {
	return (subject.aiAssistMarks ?? []).some((m) => m.field === field && m.lang === lang);
}
