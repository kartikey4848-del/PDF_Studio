"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/stores/authStore";

export function useRequireAuth() {
  const router = useRouter();
  const { user, isInitialized, isLoading, hydrate } = useAuthStore();

  useEffect(() => {
    if (!isInitialized) {
      void hydrate();
    }
  }, [isInitialized, hydrate]);

  useEffect(() => {
    if (isInitialized && !isLoading && !user) {
      router.replace("/login");
    }
  }, [isInitialized, isLoading, user, router]);

  return { user, isReady: isInitialized && !isLoading && Boolean(user) };
}
