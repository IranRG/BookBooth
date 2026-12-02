import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';

// Plain text keeps the message simple and treats customer input as text, not HTML.
export function confirmationMessage(booking, profile) {
    const when = new Intl.DateTimeFormat('en-CA', {
        timeZone: booking.timezone, dateStyle: 'full', timeStyle: 'short'
    }).format(new Date(booking.starts_at));
    return {
        to: [booking.guest_email],
        subject: 'Your BookBooth appointment is confirmed',
        text: [
            `Hi ${booking.guest_name},`, '',
            `Your appointment at ${profile.businessName} is confirmed.`,
            `Service: ${booking.service_name} (${booking.duration} minutes)`,
            `When: ${when} (${booking.timezone})`,
            `Price: $${(booking.price_cents / 100).toFixed(2)} CAD — pay in person`,
            `Address: ${profile.address || 'Contact the business for directions.'}`,
            `Booking reference: ${booking.id.toUpperCase()}`, '',
            `To change or cancel, contact the business: ${profile.phone}.`
        ].join('\n')
    };
}

// Preview is the default: it saves a private text file without sending email.
// Tests supply fake email connections, so no test needs an email account.
export function createConfirmationSender({ dataDir, env = {}, fetchEmail = fetch,
    createTransport = nodemailer.createTransport }) {
    const mode = env.EMAIL_MODE || 'preview';
    if (!['preview', 'gmail', 'resend'].includes(mode)) throw new Error('EMAIL_MODE must be preview, gmail or resend.');
    if (mode === 'resend' && (!env.RESEND_API_KEY || !env.EMAIL_FROM)) {
        throw new Error('Set RESEND_API_KEY and EMAIL_FROM before enabling email.');
    }
    let gmail;
    const gmailUser = (env.GMAIL_USER || '').trim();
    if (mode === 'gmail') {
        // Google displays app passwords in groups. Remove the spaces when pasted.
        const password = (env.GMAIL_APP_PASSWORD || '').replace(/\s/g, '');
        if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(gmailUser) || !password) {
            throw new Error('Set GMAIL_USER and GMAIL_APP_PASSWORD in .env before enabling Gmail.');
        }
        gmail = createTransport({
            host: 'smtp.gmail.com', port: 465, secure: true,
            auth: { user: gmailUser, pass: password },
            connectionTimeout: 8000, greetingTimeout: 8000,
            socketTimeout: 8000, dnsTimeout: 8000,
            disableFileAccess: true, disableUrlAccess: true
        });
    }
    return async function sendConfirmation(booking, profile) {
        const message = confirmationMessage(booking, profile);
        if (mode === 'preview') {
            const folder = path.join(dataDir, 'emails');
            mkdirSync(folder, { recursive: true });
            writeFileSync(path.join(folder, `${booking.id}.txt`),
                `To: ${message.to[0]}\nSubject: ${message.subject}\n\n${message.text}`, 'utf8');
            return 'preview';
        }
        if (mode === 'gmail') {
            // Send from the configured Gmail account, never from a guest's address.
            const result = await gmail.sendMail({
                from: { name: 'BookBooth', address: gmailUser }, ...message
            });
            if (!result.accepted?.length) throw new Error('Gmail did not accept the confirmation.');
            return 'sent';
        }
        const response = await fetchEmail('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${env.RESEND_API_KEY}`,
                'Content-Type': 'application/json',
                'Idempotency-Key': `booking-${booking.id}`
            },
            body: JSON.stringify({ from: env.EMAIL_FROM, ...message }),
            signal: AbortSignal.timeout(8000)
        });
        if (!response.ok) throw new Error('Email service did not accept the confirmation.');
        // Accepted by the provider does not guarantee arrival in the inbox.
        return 'sent';
    };
}
