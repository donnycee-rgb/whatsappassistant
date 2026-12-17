import { notFound } from 'next/navigation';

/** Unknown paths render the localized not-found page inside the app shell. */
export default function CatchAllPage(): never {
  notFound();
}
