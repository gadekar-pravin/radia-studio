/**
 * Single autosaved draft persistence in chrome.storage.local with explicit quota/error reporting.
 */

import { validateScene } from '../engine/scene-graph.js';

export const DRAFT_STORAGE_KEY = 'radia_active_draft_v1';
export const SESSION_SAMPLED_TAB_KEY = 'radia_last_sampled_tab_id';
export const SESSION_STUDIO_TAB_KEY = 'radia_studio_tab_id';

export async function loadDraft() {
  try {
    const result = await chrome.storage.local.get(DRAFT_STORAGE_KEY);
    const raw = result?.[DRAFT_STORAGE_KEY];
    if (!raw) return null;
    return validateScene(raw);
  } catch (err) {
    console.error('[Radia] Failed to load draft:', err);
    return null;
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

export async function getLastSampledTabId() {
  try {
    const res = await chrome.storage.session.get(SESSION_SAMPLED_TAB_KEY);
    return res?.[SESSION_SAMPLED_TAB_KEY] ?? null;
  } catch {
    return null;
  }
}

export async function setLastSampledTabId(tabId) {
  try {
    await chrome.storage.session.set({ [SESSION_SAMPLED_TAB_KEY]: tabId ?? null });
  } catch (err) {
    console.warn('[Radia] Could not persist lastSampledTabId:', err);
  }
}
