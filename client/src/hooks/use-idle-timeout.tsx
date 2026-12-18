import { useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { queryClient } from "@/lib/queryClient";
import type { SafeUser } from "@shared/schema";

export const IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes (300 seconds)
export const SESSION_TIMEOUT_NOTICE_KEY = "atk_session_timeout_notice";
const HEARTBEAT_THROTTLE_MS = 30 * 1000; // sync backend at most once per 30s

export function useIdleTimeout(user: SafeUser | null) {
  const [location, setLocation] = useLocation();
  const timerRef = useRef<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const lastHeartbeatRef = useRef<number>(0);
  const isLockingRef = useRef<boolean>(false);

  const triggerAutoLock = useCallback(async () => {
    if (isLockingRef.current) return;
    isLockingRef.current = true;

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    try {
      await fetch("/api/session/auto-lock", {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // Even if network fails, clear client state and require re-login
    } finally {
      sessionStorage.setItem(SESSION_TIMEOUT_NOTICE_KEY, "1");
      await queryClient.cancelQueries();
      queryClient.setQueryData(["/api/user"], null);
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== "/api/user",
      });
      setLocation("/login");
      isLockingRef.current = false;
    }
  }, [setLocation]);

  const sendHeartbeatIfNeeded = useCallback(() => {
    const now = Date.now();
    if (now - lastHeartbeatRef.current >= HEARTBEAT_THROTTLE_MS) {
      lastHeartbeatRef.current = now;
      fetch("/api/session/heartbeat", {
        method: "POST",
        credentials: "include",
      })
        .then((res) => {
          if (res.status === 401) {
            triggerAutoLock();
          }
        })
        .catch(() => {
          // Ignore transient network errors during heartbeat
        });
    }
  }, [triggerAutoLock]);

  const resetTimer = useCallback(() => {
    if (isLockingRef.current) return;
    lastActivityRef.current = Date.now();

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }

    timerRef.current = window.setTimeout(() => {
      triggerAutoLock();
    }, IDLE_TIMEOUT_MS);

    sendHeartbeatIfNeeded();
  }, [triggerAutoLock, sendHeartbeatIfNeeded]);

  // Reset idle timer when navigating between menus/pages
  useEffect(() => {
    if (!user) return;
    resetTimer();
  }, [location, user, resetTimer]);

  useEffect(() => {
    if (!user) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return;
    }

    isLockingRef.current = false;
    lastHeartbeatRef.current = Date.now();
    resetTimer();

    const handleUserActivity = () => {
      resetTimer();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        const elapsed = Date.now() - lastActivityRef.current;
        if (elapsed >= IDLE_TIMEOUT_MS) {
          triggerAutoLock();
        }
      }
    };

    const windowEvents: Array<keyof WindowEventMap> = [
      "mousemove",
      "mousedown",
      "click",
      "keydown",
      "input",
      "touchstart",
    ];

    windowEvents.forEach((eventName) => {
      window.addEventListener(eventName, handleUserActivity, { passive: true });
    });
    // Use capture phase for scroll so scrolling inside nested containers also resets the timer
    document.addEventListener("scroll", handleUserActivity, {
      capture: true,
      passive: true,
    });
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      windowEvents.forEach((eventName) => {
        window.removeEventListener(eventName, handleUserActivity);
      });
      document.removeEventListener("scroll", handleUserActivity, {
        capture: true,
      });
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [user, resetTimer, triggerAutoLock]);
}
