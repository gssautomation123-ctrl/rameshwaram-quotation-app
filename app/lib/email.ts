/** The clients form allows several addresses separated by commas or semicolons. */
export function splitEmails(value?: string | null): string[] {
    return (value || '').split(/[,;]/).map(e => e.trim()).filter(e => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e))
}

/** Makes text safe to place inside an HTML email. */
export function escapeHtml(value: unknown): string {
    return String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
}

/** Sender for every email. The address must belong to a domain verified in Resend. */
export function emailSender(companyName: string): string {
    const name = companyName.replace(/[<>"\r\n]/g, '').trim() || 'The Rameshwaram Cafe'
    return `"${name}" <${process.env.EMAIL_FROM || 'hello@hashtaghype.in'}>`
}

export const MAX_PDF_BYTES = 4 * 1024 * 1024

/** Turns the PDF text sent by a page into a file, or null when it is not a PDF under 4 MB. */
export function readPdf(base64: unknown): Buffer | null {
    if (typeof base64 !== 'string') return null
    const pdf = Buffer.from(base64, 'base64')
    return pdf.length <= MAX_PDF_BYTES && pdf.subarray(0, 5).toString('latin1') === '%PDF-' ? pdf : null
}

/** Event dates have no time, so show them the same way wherever the server runs. */
export function emailDate(date: string): string {
    return new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
}
