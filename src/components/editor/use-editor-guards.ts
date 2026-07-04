"use client";

import { useEffect, useRef } from "react";

/**
 * Ctrl/Cmd+S runs `save` instead of the browser's save dialog. Listens on
 * window so it works with focus anywhere on the page, including inside
 * CodeMirror (basicSetup binds no Mod-s, so the event bubbles out). The
 * default is always suppressed — a no-op save must not open the dialog.
 */
export function useSaveShortcut(save: () => void) {
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === "s"
      ) {
        event.preventDefault();
        saveRef.current();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

const LEAVE_MESSAGE = "You have unsaved changes — leave without saving?";

/**
 * While `dirty`, confirm before the page is left: `beforeunload` covers
 * reload/close/external URLs; in-app navigation has no App Router event, so
 * link clicks are intercepted in the capture phase — before next/link's own
 * click handler — and cancelled if the user declines. Same-page anchors,
 * downloads, new-tab links, and modified clicks pass through untouched.
 */
export function useUnsavedChangesGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      // Chrome requires returnValue to be set for the prompt to appear.
      event.returnValue = "";
    }
    function onClickCapture(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target =
        event.target instanceof Element
          ? event.target
          : (event.target as Node | null)?.parentElement;
      const anchor = target?.closest<HTMLAnchorElement>("a[href]");
      if (
        !anchor ||
        anchor.hasAttribute("download") ||
        anchor.getAttribute("target") === "_blank" ||
        anchor.getAttribute("href")?.startsWith("#") ||
        // Cross-origin loads fall through to beforeunload — confirming here
        // too would prompt twice.
        new URL(anchor.href, window.location.href).origin !==
          window.location.origin
      ) {
        return;
      }
      if (!window.confirm(LEAVE_MESSAGE)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClickCapture, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClickCapture, true);
    };
  }, [dirty]);
}
