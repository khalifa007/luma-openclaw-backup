import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'Luma privacy policy and data handling practices. Learn how we collect, use, and protect your data.',
  alternates: {
    canonical: '/privacy',
  },
};

export default function PrivacyPage() {
  return (
    <div className="min-h-dvh bg-bg">
      {/* Top bar */}
      <header
        className="flex items-center gap-3 px-4 py-3 bg-surface sticky top-0 z-10"
        style={{
          borderBottom: '1.5px solid rgba(0,0,0,0.08)',
          boxShadow: '0 2px 6px rgba(0,0,0,0.04)',
        }}
      >
        <Link
          href="/login"
          className="h-10 w-10 inline-flex items-center justify-center rounded-xl bg-surface text-text hover:bg-bg active:scale-95 transition-all"
          style={{ border: '1.5px solid rgba(0,0,0,0.12)' }}
          aria-label="Back"
        >
          <svg viewBox="0 0 24 24" className="w-5 h-5 rtl:scale-x-[-1]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </Link>
        <h1 className="text-base font-semibold text-text">Privacy Policy</h1>
      </header>

      <div className="max-w-lg mx-auto px-4 py-6 space-y-5">
        <div
          className="bg-surface rounded-2xl p-5 sm:p-7"
          style={{
            border: '1.5px solid rgba(0,0,0,0.12)',
            boxShadow: '0 6px 18px rgba(0,0,0,0.10)',
          }}
        >
          <p className="text-xs text-muted mb-6">Last updated: February 21, 2026</p>

          <div className="space-y-6 text-sm text-text leading-relaxed">
            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">1. Information We Collect</h2>
              <p className="mb-2">When you use Luma, we collect:</p>
              <ul className="list-disc list-inside space-y-1 text-muted">
                <li><strong className="text-text">Account information</strong> — name, email address, and profile picture from your Google account</li>
                <li><strong className="text-text">Usage data</strong> — messages sent to the AI, credit transactions, and session activity</li>
                <li><strong className="text-text">Technical data</strong> — IP address, browser type, and device information for security and performance</li>
                <li><strong className="text-text">Hosted content</strong> — any files or websites you publish through your subdomain</li>
              </ul>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">2. How We Use Your Information</h2>
              <ul className="list-disc list-inside space-y-1 text-muted">
                <li>Provide and maintain the Service, including your AI container</li>
                <li>Authenticate your identity and manage your session</li>
                <li>Process credit transactions and manage billing</li>
                <li>Route your messages to your personal AI container</li>
                <li>Serve your hosted content via your subdomain</li>
                <li>Monitor and improve Service performance and security</li>
                <li>Communicate important Service updates</li>
              </ul>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">3. AI Chat Data</h2>
              <p>
                Your chat messages are sent to your dedicated AI container for processing. Messages are proxied through our API to your container and to upstream AI providers for generating responses. We do not use your conversations to train AI models. Chat history is stored within your container and is not accessible to other users.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">4. Subdomain &amp; Published Content</h2>
              <p>
                If you are a subscribed user and claim a subdomain (e.g., <span className="font-mono text-xs bg-yellow-light px-1.5 py-0.5 rounded-md">yourname.luma.om</span>), any content you publish is publicly accessible on the internet. You are responsible for ensuring that your published content complies with applicable laws and does not infringe on third-party rights.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">5. Data Storage &amp; Retention</h2>
              <p className="mb-2">
                Your account data (name, email, credits, sessions) is stored in our database. Your AI container data is stored within your Docker container:
              </p>
              <ul className="list-disc list-inside space-y-1 text-muted">
                <li><strong className="text-text">Free users</strong> — containers may be removed after 24 hours of inactivity; data within is lost</li>
                <li><strong className="text-text">Subscribed users</strong> — containers persist as long as the subscription is active</li>
              </ul>
              <p className="mt-2">
                Containers do not use persistent volumes. If a container is removed, all data inside it is permanently deleted.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">6. Third-Party Services</h2>
              <p className="mb-2">We use the following third-party services:</p>
              <ul className="list-disc list-inside space-y-1 text-muted">
                <li><strong className="text-text">Google OAuth</strong> — for authentication (subject to Google&apos;s Privacy Policy)</li>
                <li><strong className="text-text">AI providers</strong> — upstream language model providers process your chat messages to generate responses</li>
              </ul>
              <p className="mt-2">
                We do not sell your personal data to third parties.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">7. Cookies &amp; Sessions</h2>
              <p>
                We use session cookies to keep you signed in. These are essential for the Service to function and are not used for tracking or advertising. Sessions are stored server-side and linked to your account.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">8. Data Security</h2>
              <p>
                We implement reasonable security measures to protect your data, including encrypted connections (HTTPS), isolated containers per user, and server-side session management. However, no method of transmission over the internet is 100% secure.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">9. Your Rights</h2>
              <p className="mb-2">You have the right to:</p>
              <ul className="list-disc list-inside space-y-1 text-muted">
                <li><strong className="text-text">Access</strong> — view your account data in Settings</li>
                <li><strong className="text-text">Delete</strong> — permanently delete your account, sessions, credit history, and AI container from Settings</li>
                <li><strong className="text-text">Export</strong> — download your data from within your AI container before deletion</li>
                <li><strong className="text-text">Withdraw consent</strong> — stop using the Service and delete your account at any time</li>
              </ul>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">10. Children&apos;s Privacy</h2>
              <p>
                Luma is not intended for use by anyone under the age of 13. We do not knowingly collect personal information from children. If you believe a child has provided us with personal data, please contact us.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">11. Changes to This Policy</h2>
              <p>
                We may update this Privacy Policy from time to time. Changes will be posted on this page with an updated date. Continued use of the Service after changes constitutes acceptance.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">12. Contact</h2>
              <p>
                For privacy-related questions or requests, contact us at <a href="mailto:support@luma.om" className="text-blue-muted hover:underline">support@luma.om</a>.
              </p>
            </section>
          </div>
        </div>

        {/* Link to terms */}
        <div className="text-center pb-4">
          <Link href="/terms" className="text-sm text-muted hover:text-text transition-colors">
            Terms of Service
          </Link>
        </div>
      </div>
    </div>
  );
}
