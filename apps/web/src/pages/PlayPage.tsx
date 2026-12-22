import { Link } from 'react-router-dom';
import { ConnectionStatusBadge } from '../components/ConnectionStatusBadge';
import { useSocketConnection } from '../lib/socket';

export function PlayPage() {
  const connection = useSocketConnection('player');

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col gap-5 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black">
            Buzz <span className="text-buzz-yellow">Play</span>
          </h1>
          <p className="text-xs text-white/70">Manette / buzzer smartphone</p>
        </div>
        <Link
          to="/"
          className="rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold"
        >
          Accueil
        </Link>
      </header>

      <ConnectionStatusBadge connection={connection} />

      <section className="rounded-3xl border-4 border-buzz-navy bg-buzz-surface p-5 shadow-cartoon">
        <h2 className="text-lg font-black text-buzz-yellow">Profil joueur (bientôt)</h2>
        <p className="mt-1 text-sm text-white/75">
          À la prochaine étape : choix d&apos;un profil existant ou saisie du prénom sans mot de
          passe, et sélection d&apos;un avatar cartoon.
        </p>
      </section>

      <section className="grid grid-cols-2 gap-3 opacity-60">
        <div className="rounded-2xl border-4 border-buzz-navy bg-buzz-coral p-6 text-center text-lg font-black shadow-cartoon">
          A
        </div>
        <div className="rounded-2xl border-4 border-buzz-navy bg-buzz-cyan p-6 text-center text-lg font-black text-buzz-navy shadow-cartoon">
          B
        </div>
        <div className="rounded-2xl border-4 border-buzz-navy bg-buzz-yellow p-6 text-center text-lg font-black text-buzz-navy shadow-cartoon">
          C
        </div>
        <div className="rounded-2xl border-4 border-buzz-navy bg-buzz-green p-6 text-center text-lg font-black text-buzz-navy shadow-cartoon">
          D
        </div>
      </section>
    </main>
  );
}
