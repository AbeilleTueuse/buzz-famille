import { Link } from 'react-router-dom';
import { CharacterAvatar } from '../components/CharacterAvatar';
import { DEFAULT_CHARACTERS } from '@buzz/shared';

export function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col items-center justify-center gap-8 px-6 py-12 text-center">
      <div className="space-y-3">
        <span className="inline-block rounded-full border-2 border-buzz-navy bg-buzz-yellow px-4 py-1 text-sm font-black uppercase tracking-wider text-buzz-navy shadow-cartoon">
          V1 Jouable
        </span>
        <h1 className="cartoon-outline text-5xl font-black tracking-tight sm:text-6xl">
          Buzz <span className="text-buzz-yellow">Famille</span>
        </h1>
        <p className="mx-auto max-w-xl text-white/75">
          Quiz familial local 2D Cartoon (2 à 8 joueurs). Ouvrez la TV en plein écran et rejoignez
          avec vos téléphones !
        </p>
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        {DEFAULT_CHARACTERS.map((char) => (
          <CharacterAvatar key={char.id} avatarId={char.id} size={58} animated={false} />
        ))}
      </div>

      <div className="grid w-full gap-4 sm:grid-cols-3">
        <Link
          to="/tv"
          className="rounded-3xl border-4 border-buzz-navy bg-buzz-cyan p-6 text-left text-buzz-navy shadow-cartoon transition hover:-translate-y-1"
        >
          <div className="text-2xl font-black">/tv</div>
          <p className="mt-2 text-sm font-semibold opacity-85">
            Plateau TV 2D Cartoon + QR Code LAN
          </p>
        </Link>

        <Link
          to="/play"
          className="rounded-3xl border-4 border-buzz-navy bg-buzz-coral p-6 text-left text-white shadow-cartoon transition hover:-translate-y-1"
        >
          <div className="text-2xl font-black">/play</div>
          <p className="mt-2 text-sm font-semibold opacity-90">
            Manette / buzzer smartphone + profils
          </p>
        </Link>

        <Link
          to="/admin"
          className="rounded-3xl border-4 border-buzz-navy bg-buzz-green p-6 text-left text-buzz-navy shadow-cartoon transition hover:-translate-y-1"
        >
          <div className="text-2xl font-black">/admin</div>
          <p className="mt-2 text-sm font-semibold opacity-85">
            Panneau hôte, santé serveur & stats famille
          </p>
        </Link>
      </div>
    </main>
  );
}
