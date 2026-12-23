import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { messages } from "@/config/messages";
import { routes } from "@/config/routes";

export const metadata = { title: messages.notFoundTitle };

export default function NotFound() {
  return (
    <main className="mx-auto max-w-prose px-4 py-24 sm:px-6">
      <Logo className="h-9" />
      <h1 className="mt-12 text-h1">{messages.notFoundTitle}</h1>
      <p className="mt-4">{messages.notFoundHint}</p>
      <Button asChild className="mt-8">
        <Link href={routes.home}>{messages.backHome}</Link>
      </Button>
    </main>
  );
}
