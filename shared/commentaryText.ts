export function visibleCommentary(text: string): string {
    return text.replace(/\s*(?:\[[a-z][a-z, -]*\]\s*)+/gi, (tags: string, offset: number) => {
        const before = text.charAt(offset - 1);
        const after = text.charAt(offset + tags.length);
        if (!before || !after || /[«(]/.test(before) || /[.,!?;:…»)]/.test(after)) return '';
        return ' ';
    }).trim();
}
