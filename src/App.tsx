import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  NAV_ITEMS,
  RetentionDashboard,
  type NavSection,
} from './components/RetentionDashboard.tsx';
import type { DashboardPayload } from './types.ts';

export default function App() {
  const [payload, setPayload] = useState<DashboardPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');

  useEffect(() => {
    let active = true;
    const loadDashboard = async () => {
      setLoading(true);
      setFetchError(null);
      try {
        const response = await fetch('/api/dashboard');
        const json = (await response.json()) as DashboardPayload & { error?: string };
        if (!response.ok) {
          throw new Error(json.error ?? 'Gagal memuat data Olist.');
        }
        if (active) setPayload(json);
      } catch (err) {
        if (active) {
          setFetchError(err instanceof Error ? err.message : 'Gagal memuat data Olist.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadDashboard();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="obsidian-canvas min-h-screen w-full text-[#F5F0F4]">
      <div className="flex min-h-screen w-full flex-col lg:flex-row">
        {/* Sidebar kiri setinggi layar & menempel di kiri (desktop) / bar pil atas (HP) */}
        <aside className="shrink-0 border-b border-[#3A323C] bg-[#0B090C] p-4 lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-[248px] lg:flex-col lg:border-b-0 lg:border-r lg:p-5">
          <div className="mb-4 flex items-center gap-2.5 px-1 lg:mb-8">
            <span className="h-2.5 w-2.5 rounded-full bg-[#B784A7]" />
            <span className="text-lg font-semibold tracking-tight text-[#F5F0F4]">
              Olist Retention
            </span>
          </div>

          <nav
            aria-label="Navigasi utama"
            className="flex flex-wrap gap-2 lg:flex-col lg:gap-1.5"
          >
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const isActive = activeNav === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveNav(id)}
                  className={`flex items-center gap-2.5 rounded-full px-4 py-2.5 text-sm font-medium transition-all ${
                    isActive
                      ? 'nav-pill-active'
                      : 'border border-transparent text-[#9C929E] hover:border-[#3A323C] hover:text-[#F5F0F4]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Konten utama memenuhi lebar sisa layar dengan padding 16-24px */}
        <main className="min-w-0 flex-1 space-y-5 px-4 py-4 sm:px-6 sm:py-6">
          {loading && (
            <div className="panel-obsidian flex items-center gap-3 px-6 py-8 text-sm text-[#9C929E]">
              <Loader2 className="h-5 w-5 animate-spin text-[#B784A7]" />
              <span>Mengolah data Olist...</span>
            </div>
          )}

          {!loading && fetchError && (
            <div
              role="alert"
              className="rounded-[18px] border border-[#B784A7]/50 bg-[#B784A7]/10 px-5 py-3.5 text-sm text-[#F5F0F4]"
            >
              {fetchError}
            </div>
          )}

          {!loading && payload && !payload.ready && (
            <div
              role="alert"
              className="rounded-[18px] border border-[#B784A7]/50 bg-[#B784A7]/10 px-5 py-3.5 text-sm text-[#F5F0F4]"
            >
              {payload.error ?? 'File dataset Olist belum lengkap.'}
            </div>
          )}

          {!loading && payload && payload.ready && payload.data && (
            <RetentionDashboard
              data={payload.data}
              activeNav={activeNav}
              onSelectNav={setActiveNav}
            />
          )}
        </main>
      </div>
    </div>
  );
}
