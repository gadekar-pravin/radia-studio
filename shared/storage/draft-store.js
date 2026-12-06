/**
 * Single autosaved draft persistence in chrome.storage.local with explicit read/write error reporting,
 * plus ephemeral session metadata (last sampled tab/window, pending recolor undo).
 */

import { validateScene } from '../engine/scene-graph.js';

export const DRAFT_STORAGE_KEY = 'radia_active_draft_v1';
export const SESSION_SAMPLED_TAB_KEY = 'radia_last_sampled_tab';
export const SESSION_PENDING_UNDO_KEY = 'radia_pending_sample_undo';
export const SESSION_STUDIO_TAB_KEY = 'radia_studio_tab_id';

/**
 * Loads the persisted draft. Never conflates a storage read error with a missing draft.
 * @returns {Promise<{ok: true, scene: object|null} | {ok: false, scene: null, error: string}>}
 */
export async function loadDraft() {
  try {
    const result = await chrome.storage.local.get(DRAFT_STORAGE_KEY);
    const raw = result?.[DRAFT_STORAGE_KEY];
    if (!raw) {
      return { ok: true, scene: null };
    }
    return { ok: true, scene: validateScene(raw) };
  } catch (err) {
    const message = String(err?.message || err || 'Unknown storage read error');
    console.error('[Radia] Failed to load draft:', err);
    return { ok: false, scene: null, error: message };
  }
}

export async function saveDraft(scene) {
  const validated = validateScene(scene);
  try {
    await chrome.storage.local.set({ [DRAFT_STORAGE_KEY]: validated });
    return { ok: true, scene: validated };
  } catch (err) {
    const message = String(err?.message || err || 'Unknown storage error');
    const isQuotaError = /quota|QUOTA_BYTES/i.test(message);
    console.error('[Radia] Failed to save draft:', err);
    return {
      ok: false,
      scene: validated,
      error: message,
      isQuotaError,
    };
  }
}

export async function getLastSampledTab() {
  try {
    const res = await chrome.storage.session.get(SESSION_SAMPLED_TAB_KEY);
    return res?.[SESSION_SAMPLED_TAB_KEY] ?? null;
  } catch {
    return null;
  }
}

export async function setLastSampledTab(info) {
  try {
    await chrome.storage.session.set({
      [SESSION_SAMPLED_TAB_KEY]: info ? { tabId: info.tabId ?? null, windowId: info.windowId ?? null } : null,
    });
  } catch (err) {
    console.warn('[Radia] Could not persist lastSampledTab:', err);
  }
}

export async function getPendingSampleUndo() {
  try {
    const res = await chrome.storage.session.get(SESSION_PENDING_UNDO_KEY);
    return res?.[SESSION_PENDING_UNDO_KEY] ?? null;
  } catch {
    return null;
  }
}

export async function setPendingSampleUndo(entry) {
  try {
    await chrome.storage.session.set({
      [SESSION_PENDING_UNDO_KEY]: entry ?? null,
    });
  } catch (err) {
    console.warn('[Radia] Could not persist pendingSampleUndo:', err);
  }
}

export async function getStudioTabId() {
  try {
    const res = await chrome.storage.session.get(SESSION_STUDIO_TAB_KEY);
    const id = res?.[SESSION_STUDIO_TAB_KEY];
    return typeof id === 'number' ? id : null;
  } catch {
    return null;
  }
}

export async function setStudioTabId(tabId) {
  try {
    await chrome.storage.session.set({
      [SESSION_STUDIO_TAB_KEY]: typeof tabId === 'number' ? tabId : null,
    });
  } catch (err) {
    console.warn('[Radia] Could not persist studioTabId:', err);
  }
}
