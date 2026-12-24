"use client";

import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { signOutAction } from "./sign-out-action";

export function SignOutButton() {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      className="px-3"
      loading={pending}
      onClick={() => startTransition(() => signOutAction())}
    >
      退出
    </Button>
  );
}
