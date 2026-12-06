import { Resend } from 'resend';
import { htmlToText } from './email/design-system';

// Cache credentials to avoid repeated API calls
let cachedCredentials: { apiKey: string; fromEmail: string } | null = null;

// Development mode storage for verification codes
interface VerificationCodeStorage {
  email: string;
  code: string;
  subject: string;
  timestamp: number;
}

let lastVerificationCode: VerificationCodeStorage | null = null;

// Export function to get last verification code (for debug endpoint)
export function getLastVerificationCode(): VerificationCodeStorage | null {
  return lastVerificationCode;
}

async function getCredentials() {
  // Return cached credentials if available
  if (cachedCredentials) {
    console.log('[RESEND] Using cached credentials');
    return cachedCredentials;
  }

  // Check for direct API key in environment variables first
  const directApiKey = process.env.RESEND_API_KEY;
  
  if (directApiKey) {
    console.log('[RESEND] Using RESEND_API_KEY from environment variables');
    
    // In production, RESEND_FROM_EMAIL is required to avoid silent failures
    const fromEmail = process.env.RESEND_FROM_EMAIL;
    
    if (!fromEmail) {
      // Allow fallback to test domain only in development
      if (process.env.NODE_ENV === 'development') {
        console.warn('[RESEND] RESEND_FROM_EMAIL not set, using test domain (development only)');
        cachedCredentials = {
          apiKey: directApiKey,
          fromEmail: 'onboarding@resend.dev'
        };
        return cachedCredentials;
      }
      
      // Fail fast in production
      console.error('[RESEND] RESEND_FROM_EMAIL environment variable is required in production');
      throw new Error('RESEND_FROM_EMAIL is not configured. Add it to secrets with your verified domain email (e.g., no-reply@mail.studioleflow.com)');
    }
    
    cachedCredentials = {
      apiKey: directApiKey,
      fromEmail: fromEmail
    };
    
    return cachedCredentials;
  }

  throw new Error('RESEND_API_KEY is not configured. Add it to your environment variables.');
}

export async function getResendClient() {
  try {
    const credentials = await getCredentials();
    console.log('[RESEND] Creating Resend client with fromEmail:', credentials.fromEmail);
    return {
      client: new Resend(credentials.apiKey),
      fromEmail: credentials.fromEmail
    };
  } catch (error) {
    console.error('[RESEND] Error getting Resend client:', error);
    throw error;
  }
}

// Helper function to extract verification code from HTML
function extractVerificationCode(html: string): string | null {
  // The OTP panel marks its code (email/design-system.ts EmailOTP); fall back
  // to the first 6-digit number for anything else
  const marked = html.match(/data-otp="(\d{6})"/);
  if (marked?.[1]) return marked[1];
  const codeMatch = html.match(/\b(\d{6})\b/);
  return codeMatch?.[1] ?? null;
}

// Helper function for sending emails
export async function sendEmail({
  to,
  subject,
  html,
  text,
  attachments,
  replyTo,
  headers,
}: {
  to: string;
  subject: string;
  html: string;
  /** Plain-text part; derived from the HTML when omitted. */
  text?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  attachments?: Array<{
    filename: string;
    content: string;
    encoding?: string;
    contentType?: string;
    contentId?: string;
  }>;
}) {
  const isDevelopment = process.env.NODE_ENV === 'development';
  
  console.log('[RESEND] Sending email to:', to);
  console.log('[RESEND] Subject:', subject);

  const { client, fromEmail } = await getResendClient();

  console.log('[RESEND] From email:', fromEmail);

  try {
    const { data, error } = await client.emails.send({
      from: fromEmail,
      to,
      subject,
      html,
      text: text ?? htmlToText(html),
      // The SDK maps camelCase options to the API's snake_case itself - passing
      // reply_to / content_type directly was silently dropped (replies used to
      // go to the noreply address).
      ...(replyTo && { replyTo }),
      ...(headers && { headers }),
      ...(attachments && {
        attachments: attachments.map(a => ({
          filename: a.filename,
          content: a.content,
          ...(a.encoding && { encoding: a.encoding }),
          ...(a.contentType && { contentType: a.contentType }),
          ...(a.contentId && { contentId: a.contentId }),
        })),
      }),
    });

    if (error) {
      // Check if this is a test mode restriction error
      const isTestModeError = error.message?.includes('only send testing emails') || 
                              error.message?.includes('verify a domain');
      
      if (isDevelopment && isTestModeError) {
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('🔧 [RESEND] TEST MODE DETECTED - Using Development Fallback');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('📧 Recipient:', to);
        console.log('📨 Subject:', subject);
        
        // Try to extract verification code
        const code = extractVerificationCode(html);
        if (code) {
          console.log('🔑 VERIFICATION CODE:', code);
          
          // Store for debug endpoint
          lastVerificationCode = {
            email: to,
            code: code,
            subject: subject,
            timestamp: Date.now()
          };
          
          console.log('💡 Use GET /api/debug/verification-code to retrieve this code');
        } else {
          console.log('📄 Email content (first 200 chars):', html.substring(0, 200));
        }
        
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('ℹ️  To enable real emails, verify your domain at resend.com/domains');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        
        // Return mock success in development
        return {
          success: true,
          messageId: 'dev-mode-' + Date.now(),
          data: { id: 'dev-mode-' + Date.now() }
        };
      }
      
      // Re-throw if not a test mode error or not in development
      console.error('[RESEND] Failed to send email:', error);
      throw new Error(error.message);
    }

    console.log('[RESEND] Email sent successfully. ID:', data?.id);
    
    return { 
      success: true, 
      messageId: data?.id,
      data 
    };
  } catch (error: any) {
    // Catch network or unexpected errors
    console.error('[RESEND] Unexpected error sending email:', error);
    throw error;
  }
}
