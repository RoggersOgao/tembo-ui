export interface EmailTemplate {
  subject: string
  html: (data: any) => string
  text?: (data: any) => string
}

// Helper function to convert template literals to single line strings
const inline = (style: string) => style.replace(/\s+/g, " ").trim()

/** Names of buckets and people are typed by people: they must not turn into markup in somebody's inbox. */
const esc = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!
  )

// Basic styles for email compatibility
const styles = {
  container: inline(`
    max-width: 600px; 
    margin: 0 auto; 
    background: #ffffff; 
    border: 1px solid #e5e7eb;
    font-family: 'Onest','Open Sans',Helvetica,Arial,sans-serif;
  `),

  body: inline(`
    font-family: 'Onest','Open Sans',Helvetica,Arial,sans-serif;
    line-height: 1.5; 
    color: #111827;
    margin: 0; 
    padding: 20px;
  `),

  content: inline(`
    padding: 30px 20px;
    background: #ffffff;
  `),

  button: inline(`
    display: inline-block; 
    padding: 12px 24px; 
    background: #000000; 
    color: #ffffff; 
    text-decoration: none; 
    border-radius: 80px; 
    font-weight: bold; 
    font-size: 14px; 
    text-align: center; 
  `),

  footer: inline(`
    text-align: center; 
    padding: 20px; 
    color: #6B7280; 
    font-size: 12px; 
    background: #f9fafb;
    border-top: 1px solid #e5e7eb;
  `),

  paragraph: inline(`
    font-size: 14px;
    line-height: 1.5;
    color: #374151;
    margin-bottom: 15px;
  `),
}

// Emails about sign-in (verification, password reset, new devices) are sent by Intellisirn, not from here.
export const emailTemplates: Record<string, EmailTemplate> = {
  /** Something about the person's storage they should know, with one button. */
  notice: {
    subject: "About your Tembo storage",
    html: (data: {
      name?: string | null
      message: string
      action: string
      url: string
    }) => `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
      </head>
      <body style="${styles.body}">
        <div style="${styles.container}">
          <div style="${styles.content}">
            <p style="${styles.paragraph}">Hello${data.name ? ` ${esc(data.name)}` : ""},</p>
            <p style="${styles.paragraph}">${esc(data.message)}</p>
            <a href="${esc(data.url)}" style="${styles.button}">${esc(data.action)}</a>
          </div>
          <div style="${styles.footer}">Tembo</div>
        </div>
      </body>
      </html>`,
    text: (data) =>
      `Hello${data.name ? ` ${data.name}` : ""},\n\n${data.message}\n\n${data.action}: ${data.url}`,
  },
}
