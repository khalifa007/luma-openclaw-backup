import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'Luma terms of service and conditions of use. Read our terms before using the AI chat service.',
  alternates: {
    canonical: '/terms',
  },
};

export default function TermsPage() {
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
        <h1 className="text-base font-semibold text-text">Terms of Service</h1>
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
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">1. Acceptance of Terms</h2>
              <p>
                By accessing or using Luma (&quot;the Service&quot;), you agree to be bound by these Terms of Service. If you do not agree, do not use the Service.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">2. Description of Service</h2>
              <p>
                Luma provides a personal AI assistant through a web-based chat interface. Each user receives a dedicated containerized AI environment. Messages are processed using credits deducted from your account balance.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">3. Accounts</h2>
              <p>
                You sign in via Google OAuth. You are responsible for all activity under your account. You must not share your session or allow others to access your AI container. We reserve the right to suspend or terminate accounts that violate these terms.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">4. Credits &amp; Billing</h2>
              <p>
                Credits are consumed per message sent to the AI. Credit balances are non-transferable and non-refundable unless required by law. We may adjust credit pricing or grant promotional credits at our discretion.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">5. Subscriptions</h2>
              <p>
                Subscribed users receive additional benefits including persistent AI containers and the ability to claim a subdomain (e.g., <span className="font-mono text-xs bg-yellow-light px-1.5 py-0.5 rounded-md">yourname.luma.om</span>). Subscription terms, pricing, and renewal policies are presented at the time of purchase.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">6. Subdomains &amp; Hosted Content</h2>
              <p>
                Subscribed users may claim a subdomain and publish content from their AI container. You are solely responsible for all content published under your subdomain. We reserve the right to remove any content or reclaim any subdomain that violates these terms or applicable law.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">7. Acceptable Use</h2>
              <p className="mb-2">You agree not to:</p>
              <ul className="list-disc list-inside space-y-1 text-muted">
                <li>Use the Service for unlawful purposes</li>
                <li>Attempt to access other users&apos; containers or data</li>
                <li>Reverse-engineer or interfere with the Service infrastructure</li>
                <li>Publish harmful, abusive, or illegal content via your subdomain</li>
                <li>Resell or redistribute access to the Service</li>
              </ul>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">8. Container &amp; Data Persistence</h2>
              <p>
                Free-tier containers may be reclaimed after 24 hours of inactivity. Subscribed users&apos; containers persist as long as the subscription is active. Data stored within containers is not backed up. You are responsible for exporting any data you wish to keep.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">9. Intellectual Property</h2>
              <p>
                You retain ownership of content you create using the Service. We retain all rights to the Luma platform, branding, and underlying technology. AI-generated outputs are provided as-is and may not be unique to you.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">10. Limitation of Liability</h2>
              <p>
                The Service is provided &quot;as is&quot; without warranties of any kind. We are not liable for data loss, service interruptions, or any damages arising from your use of the Service. Our total liability shall not exceed the amount you paid in the past 12 months.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">11. Termination</h2>
              <p>
                You may delete your account at any time from Settings. We may terminate or suspend your access for violations of these terms. Upon termination, your container, data, and subdomain will be permanently removed.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">12. Changes to Terms</h2>
              <p>
                We may update these terms at any time. Continued use of the Service after changes constitutes acceptance of the updated terms. Material changes will be communicated via the Service.
              </p>
            </section>

            <div className="border-t border-divider" />

            <section>
              <h2 className="text-xs font-semibold text-muted uppercase tracking-wider mb-2">13. Contact</h2>
              <p>
                For questions about these terms, contact us at <a href="mailto:support@luma.om" className="text-blue-muted hover:underline">support@luma.om</a>.
              </p>
            </section>
          </div>
        </div>

        {/* Link to privacy */}
        <div className="text-center pb-4">
          <Link href="/privacy" className="text-sm text-muted hover:text-text transition-colors">
            Privacy Policy
          </Link>
        </div>
      </div>
    </div>
  );
}
