import Link from "next/link";
import { messages } from "@/config/messages";
import { routes } from "@/config/routes";

export const metadata = { title: messages.notFoundTitle };

export default function NotFound() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-24">
      <h1 className="text-3xl font-semibold">{messages.notFoundTitle}</h1>
      <p className="mt-4">{messages.notFoundHint}</p>
      <Link className="mt-8 inline-block py-3 underline" href={routes.home}>
        {messages.backHome}
      </Link>
    </main>
  );
}
