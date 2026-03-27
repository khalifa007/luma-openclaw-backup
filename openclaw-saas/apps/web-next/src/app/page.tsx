
import Link from 'next/link';
import Header from '@/components/layout/Header';
import Footer from '@/components/layout/Footer';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';

export default function Home() {
  const features = [
    {
      icon: '🚀',
      title: 'Instant Deploy',
      description: 'Deploy your applications in seconds with our streamlined infrastructure.',
      color: 'blue' as const,
    },
    {
      icon: '🔒',
      title: 'Secure by Default',
      description: 'Enterprise-grade security with SSL, firewalls, and automatic backups.',
      color: 'green' as const,
    },
    {
      icon: '📊',
      title: 'Real-time Monitoring',
      description: 'Track performance, logs, and metrics in a beautiful dashboard.',
      color: 'purple' as const,
    },
    {
      icon: '☁️',
      title: 'Always On',
      description: 'Our infrastructure runs 24/7 to keep your instances available and performing at their best.',
      color: 'accent' as const,
    },
  ];

  const steps = [
    { icon: '📋', label: 'Configure' },
    { icon: '📦', label: 'Deploy' },
    { icon: '✅', label: 'Running' },
    { icon: '🎉', label: 'Success' },
  ];

  return (
    <div className="min-h-screen" style={{ position: 'relative' }}>
      <Header />

      <main className="pt-16">
        {/* ═══ HERO SECTION ═══ */}
        <section className="relative overflow-hidden">
          {/* Decorative doodles */}
          <div className="doodle-circle" style={{ top: '5%', left: '-40px' }} />
          <div className="doodle-circle" style={{ top: '60%', right: '-60px', width: '180px', height: '180px', borderColor: 'var(--accent)' }} />
          <div className="doodle-circle" style={{ bottom: '-20px', left: '30%', width: '80px', height: '80px', borderColor: 'var(--green)' }} />

          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-24 md:pt-20">
            <div className="flex flex-col lg:flex-row gap-10 items-center">
              {/* Left: Main Hero Card */}
              <div className="flex-1 max-w-2xl">
                <Card variant="double" padding="lg" className="relative text-center lg:text-left">
                  {/* Small decorative badge */}
                  <div className="sketch-badge sketch-badge-green mb-6 inline-flex" style={{ transform: 'rotate(-1deg)' }}>
                    ✨ Now with Auto-Scaling!
                  </div>

                  <h1 style={{
                    fontFamily: 'var(--font-heading)',
                    fontSize: 'clamp(2.5rem, 5vw, 4rem)',
                    fontWeight: 700,
                    lineHeight: 1.1,
                    marginBottom: '1.25rem',
                  }}>
                    Hello And{' '}
                    <span className="sketch-underline" style={{ color: 'var(--primary)' }}>
                      Welcome
                    </span>
                  </h1>

                  <p style={{
                    fontFamily: 'var(--font-body)',
                    fontSize: '1.2rem',
                    color: 'var(--text-secondary)',
                    lineHeight: 1.6,
                    marginBottom: '2rem',
                    maxWidth: '480px',
                  }}>
                    Your friendly, scalable cloud instances SaaS platform for seamless growth and deployments.
                  </p>

                  {/* CTA Buttons */}
                  <div className="flex flex-col sm:flex-row gap-4 justify-center lg:justify-start">
                    <Link href="/dashboard">
                      <Button variant="dark" size="lg">
                        Get Started →
                      </Button>
                    </Link>
                    <Link href="#features">
                      <Button variant="outline" size="lg">
                        Learn More
                      </Button>
                    </Link>
                  </div>


                </Card>
              </div>

              {/* Right: Floating UI Cards (scribble style) */}
              <div className="flex-1 max-w-md w-full relative" style={{ minHeight: '400px' }}>
                {/* Tracking Card */}
                <Card variant="default" padding="sm" rotate={2} className="mb-4">
                  <div className="flex items-center gap-3 mb-3">
                    <div className="sketch-icon-sm" style={{ background: 'var(--green-light)' }}>📍</div>
                    <div>
                      <div style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.2rem' }}>Tracking Status</div>
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Today, 10Am</div>
                    </div>
                  </div>
                  <div style={{
                    background: 'var(--green-light)',
                    border: '1.5px solid var(--green)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '8px 12px',
                    fontFamily: 'var(--font-body)',
                    fontSize: '0.95rem',
                  }}>
                    ✅ Your instance is <strong>running</strong>
                  </div>
                </Card>

                {/* Step Progress */}
                <Card variant="dashed" padding="sm" className="mb-4">
                  <div className="flex items-center justify-between">
                    {steps.map((step, i) => (
                      <div key={i} className="flex flex-col items-center gap-1">
                        <div className="sketch-icon-sm" style={{ background: i < 3 ? 'var(--green-light)' : 'var(--bg-card-alt)' }}>
                          {step.icon}
                        </div>
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'var(--font-body)' }}>
                          {step.label}
                        </span>
                      </div>
                    ))}
                  </div>
                  {/* Progress line */}
                  <div className="flex items-center mt-2 px-4">
                    <div className="sketch-stepper" style={{ width: '100%', justifyContent: 'space-between' }}>
                      {[0, 1, 2, 3].map((i) => (
                        <div key={i} className="flex items-center" style={{ flex: i < 3 ? 1 : 0 }}>
                          <div className="sketch-step-dot" style={i === 3 ? { background: 'var(--border-light)', borderColor: 'var(--border-light)' } : {}} />
                          {i < 3 && <div className="sketch-step-line" style={{ flex: 1 }} />}
                        </div>
                      ))}
                    </div>
                  </div>
                </Card>

                {/* Amount Card */}
                <Card variant="accent" padding="sm" rotate={3}>
                  <div className="flex justify-between items-center mb-2">
                    <span style={{ fontFamily: 'var(--font-body)' }}>Amount</span>
                    <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.2rem' }}>$125.00</span>
                  </div>
                  <hr className="sketch-divider-solid" style={{ margin: '8px 0' }} />
                  <div className="flex justify-between items-center">
                    <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.1rem' }}>Total</span>
                    <span style={{ fontFamily: 'var(--font-heading)', fontWeight: 700, fontSize: '1.4rem', color: 'var(--primary)' }}>$150.00</span>
                  </div>
                </Card>
              </div>
            </div>
          </div>
        </section>

        {/* ═══ FEATURES SECTION ═══ */}
        <section id="features" className="py-20" style={{ background: 'var(--bg-card-alt)' }}>
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center mb-16">
              <h2 style={{
                fontFamily: 'var(--font-heading)',
                fontSize: 'clamp(2rem, 4vw, 3rem)',
                fontWeight: 700,
                marginBottom: '0.75rem',
              }}>
                Why Choose{' '}
                <span className="sketch-underline-primary sketch-underline" style={{ color: 'var(--primary)' }}>
                  Luma Cloud
                </span>
                ?
              </h2>
              <p style={{ color: 'var(--text-secondary)', maxWidth: '32rem', margin: '0 auto', fontSize: '1.1rem' }}>
                We make cloud deployment simple, secure, and adorable.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {features.map((feature, index) => (
                <Card
                  key={index}
                  variant={feature.color}
                  padding="md"
                  rotate={(index % 4 + 1) as 1 | 2 | 3 | 4}
                  className="flex gap-4 items-start"
                >
                  <div className="sketch-icon" style={{
                    background: 'var(--bg-card)',
                    flexShrink: 0,
                  }}>
                    {feature.icon}
                  </div>
                  <div>
                    <h3 style={{
                      fontFamily: 'var(--font-heading)',
                      fontSize: '1.5rem',
                      fontWeight: 700,
                      marginBottom: '0.5rem',
                    }}>
                      {feature.title}
                    </h3>
                    <p style={{ color: 'var(--text-secondary)', fontSize: '1rem' }}>
                      {feature.description}
                    </p>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* ═══ PRICING SECTION ═══ */}
        <section id="pricing" className="py-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center mb-16">
              <h2 style={{
                fontFamily: 'var(--font-heading)',
                fontSize: 'clamp(2rem, 4vw, 3rem)',
                fontWeight: 700,
                marginBottom: '0.75rem',
              }}>
                Simple,{' '}
                <span className="sketch-underline" style={{ color: 'var(--accent)' }}>
                  Pay-As-You-Go
                </span>{' '}
                Pricing
              </h2>
              <p style={{ color: 'var(--text-secondary)', maxWidth: '36rem', margin: '0 auto 1rem', fontSize: '1.1rem' }}>
                No subscriptions, no commitments. Just add credits and pay only for what you use.
              </p>
              <div style={{
                background: 'var(--green-light)',
                border: '2px solid var(--green)',
                borderRadius: 'var(--radius-md)',
                padding: '12px 24px',
                display: 'inline-block',
                marginTop: '8px',
              }}>
                <span style={{ fontFamily: 'var(--font-heading)', fontSize: '1.1rem', fontWeight: 700 }}>
                  🎁 Get $0.50 free credits on signup!
                </span>
              </div>
            </div>

            {/* Usage Rate Card */}
            <div className="max-w-2xl mx-auto mb-12">
              <Card variant="blue" padding="lg" className="text-center">
                <div className="sketch-icon mx-auto mb-4" style={{ background: 'var(--accent-light)' }}>⚡</div>
                <h3 style={{ fontFamily: 'var(--font-heading)', fontSize: '1.8rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  Usage Rate
                </h3>
                <div style={{ fontFamily: 'var(--font-heading)', fontSize: '3rem', fontWeight: 700, marginBottom: '0.5rem', color: 'var(--primary)' }}>
                  $0.02<span style={{ fontSize: '1.2rem', fontWeight: 400, color: 'var(--text-secondary)' }}>/hour</span>
                </div>
                <p style={{ color: 'var(--text-secondary)', fontSize: '1rem', marginTop: '0.5rem' }}>
                  Per active instance. Freeze anytime to stop billing!
                </p>
              </Card>
            </div>

            {/* Credit Top-Up Options */}
            <div className="text-center mb-8">
              <h3 style={{
                fontFamily: 'var(--font-heading)',
                fontSize: '1.8rem',
                fontWeight: 700,
                marginBottom: '0.5rem',
              }}>
                Add Credits to Your Account
              </h3>
              <p style={{ color: 'var(--text-secondary)', fontSize: '1rem' }}>
                Choose any amount that works for you
              </p>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-6 max-w-5xl mx-auto">
              {/* $5 Credit */}
              <Card variant="default" padding="md" rotate={1} className="text-center">
                <div className="sketch-icon mx-auto mb-4" style={{ background: 'var(--green-light)' }}>💵</div>
                <div style={{ fontFamily: 'var(--font-heading)', fontSize: '2.5rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  $5
                </div>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1rem' }}>
                  ~250 hours
                </p>
                <Button variant="outline" className="w-full">Add Credits</Button>
              </Card>

              {/* $10 Credit */}
              <Card variant="green" padding="md" rotate={2} className="text-center">
                <div className="sketch-icon mx-auto mb-4" style={{ background: 'var(--accent-light)' }}>💸</div>
                <div style={{ fontFamily: 'var(--font-heading)', fontSize: '2.5rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  $10
                </div>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1rem' }}>
                  ~500 hours
                </p>
                <Button variant="outline" className="w-full">Add Credits</Button>
              </Card>

              {/* $25 Credit - Popular */}
              <Card variant="blue" padding="md" className="text-center relative" style={{ border: '3px solid var(--primary)', transform: 'scale(1.05)' }}>
                <div className="sketch-badge" style={{
                  position: 'absolute',
                  top: '-14px',
                  left: '50%',
                  transform: 'translateX(-50%) rotate(-2deg)',
                  background: 'var(--primary)',
                  color: 'white',
                  borderColor: 'var(--border)',
                  fontFamily: 'var(--font-heading)',
                  fontWeight: 700,
                  fontSize: '0.85rem',
                  padding: '4px 12px',
                }}>
                  ⭐ POPULAR
                </div>
                <div className="sketch-icon mx-auto mb-4" style={{ background: 'var(--green-light)' }}>💰</div>
                <div style={{ fontFamily: 'var(--font-heading)', fontSize: '2.5rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  $25
                </div>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1rem' }}>
                  ~1,250 hours
                </p>
                <Button variant="dark" className="w-full">Add Credits</Button>
              </Card>

              {/* Custom Amount */}
              <Card variant="purple" padding="md" rotate={4} className="text-center">
                <div className="sketch-icon mx-auto mb-4" style={{ background: 'var(--accent-light)' }}>✨</div>
                <div style={{ fontFamily: 'var(--font-heading)', fontSize: '2.5rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                  Custom
                </div>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1rem' }}>
                  Any amount
                </p>
                <Button variant="outline" className="w-full">Add Credits</Button>
              </Card>
            </div>

            {/* Benefits List */}
            <div className="mt-12 max-w-3xl mx-auto">
              <Card variant="accent" padding="lg">
                <h4 style={{
                  fontFamily: 'var(--font-heading)',
                  fontSize: '1.4rem',
                  fontWeight: 700,
                  marginBottom: '1rem',
                  textAlign: 'center',
                }}>
                  Why Credits Are Better ☁️
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="flex items-start gap-3">
                    <span style={{ fontSize: '1.5rem' }}>✅</span>
                    <div>
                      <strong style={{ fontFamily: 'var(--font-heading)' }}>No Monthly Fees</strong>
                      <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>Only pay for active usage</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span style={{ fontSize: '1.5rem' }}>✅</span>
                    <div>
                      <strong style={{ fontFamily: 'var(--font-heading)' }}>Freeze Anytime</strong>
                      <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>Stop billing with one click</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span style={{ fontSize: '1.5rem' }}>✅</span>
                    <div>
                      <strong style={{ fontFamily: 'var(--font-heading)' }}>Credits Never Expire</strong>
                      <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>Use them whenever you need</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span style={{ fontSize: '1.5rem' }}>✅</span>
                    <div>
                      <strong style={{ fontFamily: 'var(--font-heading)' }}>Full Transparency</strong>
                      <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>Track every cent spent</p>
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        </section>

        {/* ═══ CTA SECTION ═══ */}
        <section className="py-20" style={{ background: 'var(--primary-light)' }}>
          <div className="max-w-4xl mx-auto px-4 text-center">
            <Card variant="double" padding="lg" className="relative">
              {/* Decorative elements */}
              <div style={{
                position: 'absolute',
                top: '-12px',
                right: '30px',
                transform: 'rotate(12deg)',
                fontSize: '2rem',
              }}>
                ✏️
              </div>
              <div style={{
                position: 'absolute',
                bottom: '-8px',
                left: '40px',
                transform: 'rotate(-8deg)',
                fontSize: '1.5rem',
              }}>
                ⭐
              </div>

              <h2 style={{
                fontFamily: 'var(--font-heading)',
                fontSize: 'clamp(2rem, 4vw, 3rem)',
                fontWeight: 700,
                marginBottom: '1rem',
              }}>
                Ready to Get Started?
              </h2>
              <p style={{
                color: 'var(--text-secondary)',
                marginBottom: '2rem',
                fontSize: '1.15rem',
                maxWidth: '28rem',
                margin: '0 auto 2rem',
              }}>
                Join thousands of developers who trust Luma Cloud for their deployments.
              </p>
              <Link href="/dashboard">
                <Button variant="dark" size="lg">
                  Start Free Trial ☁️
                </Button>
              </Link>
            </Card>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
