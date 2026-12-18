import React, { useState } from 'react';
import {
  ArrowLeft,
  ShieldCheck,
  FileText,
  Receipt,
  Cookie,
  Building2,
  MailCheck,
  SlidersHorizontal,
  CheckCircle2,
  AlertCircle,
  Trash2,
} from 'lucide-react';
import { useTrading } from '../context/TradingContext';
import { useConsent } from '../context/ConsentContext';
import {
  LEGAL_PLACEHOLDERS,
  LEGAL_LAST_UPDATED,
  MINIMUM_USER_AGE,
  SDK_DISCLOSURE_INVENTORY,
  STORAGE_DISCLOSURE_INVENTORY,
} from '../lib/compliance/legalConfig';

export type LegalDocTab = 'privacy' | 'terms' | 'refund' | 'cookies' | 'legal' | 'unsubscribe';

interface LegalDocumentViewProps {
  activeDoc: LegalDocTab;
}

const DOC_TABS: Array<{ id: LegalDocTab; label: string; icon: React.ReactNode }> = [
  { id: 'privacy', label: 'Privacy Policy', icon: <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'terms', label: 'Terms of Service', icon: <FileText className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'refund', label: 'Refund Policy', icon: <Receipt className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'cookies', label: 'Cookie Policy', icon: <Cookie className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'legal', label: 'Business Details', icon: <Building2 className="w-3.5 h-3.5" aria-hidden="true" /> },
  { id: 'unsubscribe', label: 'Email & Unsubscribe', icon: <MailCheck className="w-3.5 h-3.5" aria-hidden="true" /> },
];

export const LegalDocumentView: React.FC<LegalDocumentViewProps> = ({ activeDoc }) => {
  const {
    user,
    setActiveTab,
    marketingOptIn,
    updateCommunicationPreferences,
    requestAccountAndDataDeletion,
  } = useTrading();
  const { consent, openPreferences } = useConsent();

  const [unsubEmailInput, setUnsubEmailInput] = useState(user?.email || '');
  const [prefStatus, setPrefStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [isUpdatingPref, setIsUpdatingPref] = useState(false);

  const handleToggleMarketing = async (optIn: boolean) => {
    setPrefStatus(null);
    setIsUpdatingPref(true);
    try {
      const res = await updateCommunicationPreferences(optIn, unsubEmailInput.trim() || undefined);
      setPrefStatus({
        ok: res.ok,
        msg: res.message,
      });
    } finally {
      setIsUpdatingPref(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header Banner */}
      <div className="p-5 sm:p-6 rounded-3xl glass-tile border border-amber-400/25 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-mono uppercase tracking-widest text-amber-300">
            Compliance, Privacy &amp; Transparency
          </div>
          <h1 className="text-xl font-bold text-white tracking-tight">
            {DOC_TABS.find((t) => t.id === activeDoc)?.label || 'Legal Information'}
          </h1>
          <p className="text-xs text-slate-300 font-mono">
            Last updated: {LEGAL_LAST_UPDATED} · Minimum age: {MINIMUM_USER_AGE}+
          </p>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/15 border border-white/15 text-xs font-semibold text-white cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
          <span>Return to Terminal</span>
        </button>
      </div>

      {/* Document Navigation Tabs */}
      <nav aria-label="Legal and compliance pages" className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-white/[0.04] border border-white/15">
        {DOC_TABS.map((tab) => {
          const isCurrent = tab.id === activeDoc;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-current={isCurrent ? 'page' : undefined}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                isCurrent
                  ? 'bg-amber-500 text-slate-950 font-bold'
                  : 'text-slate-200 hover:text-white hover:bg-white/10'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Policy Body */}
      <article className="p-6 sm:p-8 rounded-3xl glass-tile border border-white/15 space-y-6 text-sm text-slate-200 leading-relaxed">
        {activeDoc === 'privacy' && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-white">Privacy Policy</h2>
            <p>
              <strong>{LEGAL_PLACEHOLDERS.businessName}</strong> operates the ODIN Trading System application. We design
              ODIN around data minimization: you can use the terminal locally in your browser without creating an account
              or transmitting personal data to a server.
            </p>

            <section className="space-y-2">
              <h3 className="text-base font-semibold text-amber-300">1. Data We Process</h3>
              <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-sm text-slate-200">
                <li>
                  <strong>Local-Only Mode:</strong> Trades, accounts, custom strategies, and preferences remain inside your
                  browser&apos;s IndexedDB and <code className="text-amber-300 font-mono">localStorage</code>.
                </li>
                <li>
                  <strong>Cloud Sync Mode (Optional):</strong> If you sign up with Supabase Auth (Email or Google OAuth),
                  we collect only the minimum required account fields: email address, display name, optional profile
                  avatar URL from OAuth, minimum-age confirmation boolean, and optional marketing opt-in flag.
                </li>
                <li>
                  <strong>Bring-Your-Own API Keys:</strong> Any third-party AI, market data, calendar, or webhook keys you
                  enter are encrypted using AES-256-GCM in the server vault (cloud mode) or WebCrypto / volatile memory
                  locally, and are never included in plaintext JSON backups or client analytics.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h3 className="text-base font-semibold text-amber-300">2. Third-Party SDKs &amp; Data Processors</h3>
              <div className="space-y-2.5">
                {SDK_DISCLOSURE_INVENTORY.map((sdk) => (
                  <div key={sdk.name} className="p-3.5 rounded-2xl bg-black/40 border border-white/15 space-y-1 text-xs">
                    <div className="font-bold text-white">{sdk.name}</div>
                    <p className="text-slate-300"><strong>Purpose:</strong> {sdk.purpose}</p>
                    <p className="text-slate-300"><strong>Data:</strong> {sdk.dataProcessed}</p>
                    <p className="text-amber-200"><strong>Control:</strong> {sdk.gatingStatus}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <h3 className="text-base font-semibold text-amber-300">3. Your Privacy Rights &amp; Data Deletion</h3>
              <p className="text-xs sm:text-sm text-slate-200">
                You may export your trades at any time (Settings &rarr; Data &amp; Backup), update email marketing opt-out
                preferences, or permanently delete your account and all stored local/cloud records. Contact{' '}
                <strong className="text-white">{LEGAL_PLACEHOLDERS.privacyEmail}</strong> or trigger instant self-service
                deletion below.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => requestAccountAndDataDeletion()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{user ? 'Delete Account & All Data' : 'Delete All Local Browser Data'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('unsubscribe')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold cursor-pointer"
                >
                  <MailCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Manage Email Preferences</span>
                </button>
              </div>
            </section>
          </div>
        )}

        {activeDoc === 'terms' && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-white">Terms of Service</h2>
            <p>
              By accessing or using ODIN Trading System provided by <strong>{LEGAL_PLACEHOLDERS.businessName}</strong>{' '}
              (governed under the laws of <strong>{LEGAL_PLACEHOLDERS.jurisdiction}</strong>), you agree to these Terms.
            </p>

            <section className="space-y-2">
              <h3 className="text-base font-semibold text-amber-300">1. Risk Disclosure &amp; No Financial Advice</h3>
              <p className="text-xs sm:text-sm text-slate-200">
                ODIN is strictly a software trade-journaling, rule-checklist, and historical simulation tool. Nothing inside
                the application—including AI commentary, backtest metrics, or strategy rule overlays—constitutes investment,
                financial, legal, or tax advice. Trading leveraged financial instruments carries substantial risk of loss.
                No profitability or performance outcome is guaranteed.
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-base font-semibold text-amber-300">2. Minimum Age Requirement</h3>
              <p className="text-xs sm:text-sm text-slate-200">
                You must be at least {MINIMUM_USER_AGE} years old (or the age of legal majority and digital consent in your
                jurisdiction) to register an account or use cloud synchronization features.
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-base font-semibold text-amber-300">3. Bring-Your-Own Third-Party APIs</h3>
              <p className="text-xs sm:text-sm text-slate-200">
                When connecting external providers (such as TwelveData, OANDA, NVIDIA NIM, Gemini, OpenAI, or custom
                webhooks), you remain solely responsible for complying with those providers&apos; terms and any usage charges
                incurred on your external API accounts.
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-base font-semibold text-amber-300">4. Clear Pricing &amp; No Hidden Fees</h3>
              <p className="text-xs sm:text-sm text-slate-200">
                ODIN currently operates with a <strong>$0.00 platform fee</strong> in self-hosted / local and BYO-key modes.
                There are no recurring subscriptions, surprise surcharges, or hidden checkout add-ons.
              </p>
            </section>
          </div>
        )}

        {activeDoc === 'refund' && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-white">Refund &amp; Cancellation Policy</h2>
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/35 text-xs sm:text-sm text-emerald-100">
              <strong>Current Billing Status ($0.00):</strong> ODIN Trading System does not currently charge platform
              subscription fees or process payments inside the app. All costs for external market data or AI APIs are
              billed directly by your chosen third-party providers under their own terms.
            </div>
            <section className="space-y-2 text-xs sm:text-sm">
              <h3 className="text-base font-semibold text-amber-300">If Paid Plans Are Introduced Later</h3>
              <ul className="list-disc pl-5 space-y-1.5 text-slate-200">
                <li>Total recurring or one-time pricing, taxes, and renewal terms will be displayed upfront prior to checkout with zero hidden fees.</li>
                <li>Cancellations will take effect immediately to stop the next billing cycle, without phone calls or obstruction flows.</li>
                <li>To request billing support or a refund review once paid plans exist, email <strong>{LEGAL_PLACEHOLDERS.supportEmail}</strong>.</li>
              </ul>
            </section>
          </div>
        )}

        {activeDoc === 'cookies' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-white">Cookie &amp; Browser Storage Policy</h2>
              <button
                type="button"
                onClick={openPreferences}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Manage Cookie Preferences</span>
              </button>
            </div>

            <p className="text-xs sm:text-sm text-slate-200">
              Current third-party chart embed consent status:{' '}
              <strong className="text-amber-300 font-mono">
                {consent.thirdPartyEmbeds ? 'ENABLED' : 'BLOCKED UNTIL OPT-IN'}
              </strong>
              . Essential browser storage is limited strictly to local terminal operation and user authentication.
            </p>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/15 text-amber-300 font-mono">
                    <th className="py-2 pr-3">Key / Store</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">Mechanism</th>
                    <th className="py-2 pr-3">Purpose</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {STORAGE_DISCLOSURE_INVENTORY.map((item) => (
                    <tr key={item.keyOrStore}>
                      <td className="py-2.5 pr-3 font-mono text-white">{item.keyOrStore}</td>
                      <td className="py-2.5 pr-3 text-slate-200">{item.category}</td>
                      <td className="py-2.5 pr-3 text-slate-300 font-mono">{item.mechanism}</td>
                      <td className="py-2.5 pr-3 text-slate-300">{item.purpose}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeDoc === 'legal' && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-white">Operator &amp; Business Details</h2>
            <p className="text-xs sm:text-sm text-slate-300">
              Before publishing publicly, replace these bracketed placeholders in{' '}
              <code className="text-amber-300 font-mono">src/lib/compliance/legalConfig.ts</code> with your registered operator details:
            </p>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs sm:text-sm">
              <div className="p-4 rounded-2xl bg-black/40 border border-white/15">
                <dt className="text-slate-300 font-mono text-xs">Operating Name</dt>
                <dd className="font-bold text-white mt-1">{LEGAL_PLACEHOLDERS.businessName}</dd>
              </div>
              <div className="p-4 rounded-2xl bg-black/40 border border-white/15">
                <dt className="text-slate-300 font-mono text-xs">Legal Entity</dt>
                <dd className="font-bold text-white mt-1">{LEGAL_PLACEHOLDERS.legalEntity}</dd>
              </div>
              <div className="p-4 rounded-2xl bg-black/40 border border-white/15">
                <dt className="text-slate-300 font-mono text-xs">Support &amp; Inquiries</dt>
                <dd className="font-bold text-amber-300 mt-1">{LEGAL_PLACEHOLDERS.supportEmail}</dd>
              </div>
              <div className="p-4 rounded-2xl bg-black/40 border border-white/15">
                <dt className="text-slate-300 font-mono text-xs">Privacy / Data Protection Contact</dt>
                <dd className="font-bold text-amber-300 mt-1">{LEGAL_PLACEHOLDERS.privacyEmail}</dd>
              </div>
              <div className="p-4 rounded-2xl bg-black/40 border border-white/15">
                <dt className="text-slate-300 font-mono text-xs">Registered Address</dt>
                <dd className="font-bold text-white mt-1">{LEGAL_PLACEHOLDERS.businessAddress}</dd>
              </div>
              <div className="p-4 rounded-2xl bg-black/40 border border-white/15">
                <dt className="text-slate-300 font-mono text-xs">Governing Jurisdiction</dt>
                <dd className="font-bold text-white mt-1">{LEGAL_PLACEHOLDERS.jurisdiction}</dd>
              </div>
            </dl>
          </div>
        )}

        {activeDoc === 'unsubscribe' && (
          <div className="space-y-5">
            <h2 className="text-lg font-bold text-white">Email Communication Preferences &amp; Unsubscribe</h2>
            <p className="text-xs sm:text-sm text-slate-200">
              Marketing or product announcement emails are strictly opt-in (unchecked by default at sign-up). You can
              withdraw consent or opt back in at any time below. Security/transactional authentication emails (such as
              password resets or OTP codes) are sent only when you request them.
            </p>

            {prefStatus && (
              <div
                role={prefStatus.ok ? 'status' : 'alert'}
                className={`p-3.5 rounded-2xl border text-xs flex items-center gap-2 ${
                  prefStatus.ok
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                    : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                }`}
              >
                {prefStatus.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                )}
                <span>{prefStatus.msg}</span>
              </div>
            )}

            <div className="p-4 rounded-2xl bg-black/40 border border-white/15 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-white">Current Product Updates Preference</div>
                  <div className="text-slate-300 font-mono mt-0.5">
                    {user ? `Signed in as ${user.email}` : 'Browser preference (sign in to sync with cloud profile)'}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg font-mono font-bold border ${
                    marketingOptIn
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                      : 'bg-slate-800 border-white/15 text-slate-200'
                  }`}
                >
                  {marketingOptIn ? 'OPTED IN' : 'UNSUBSCRIBED'}
                </span>
              </div>

              {!user && (
                <div className="space-y-1.5">
                  <label htmlFor="unsubscribe-email-input" className="font-semibold text-slate-200 block">
                    Email address (optional local record or sign in to update cloud profile)
                  </label>
                  <input
                    id="unsubscribe-email-input"
                    type="email"
                    value={unsubEmailInput}
                    onChange={(e) => setUnsubEmailInput(e.target.value)}
                    placeholder="trader@example.com"
                    className="w-full px-3 py-2 rounded-xl bg-black/60 border border-white/20 text-white placeholder:text-slate-400"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={isUpdatingPref}
                  onClick={() => void handleToggleMarketing(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/20 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  Unsubscribe from Marketing Emails
                </button>
                <button
                  type="button"
                  disabled={isUpdatingPref}
                  onClick={() => void handleToggleMarketing(true)}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
                >
                  Opt In to Product Updates
                </button>
              </div>
            </div>

            <p className="text-xs text-slate-300">
              If you receive messages from an external mailing provider, every broadcast email must also include a one-click
              unsubscribe link pointing to <code className="text-amber-300 font-mono">/unsubscribe</code> or your email
              service provider&apos;s unsubscribe endpoint, or send a removal request to{' '}
              <strong className="text-white">{LEGAL_PLACEHOLDERS.supportEmail}</strong>.
            </p>
          </div>
        )}
      </article>
    </div>
  );
};
