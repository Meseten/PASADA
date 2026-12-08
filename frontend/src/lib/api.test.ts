// File: frontend/src/lib/api.test.ts
// Change IDs: HIGH
// 25010 Characteristic: Maintainability

import { describe, it, expect, vi } from 'vitest';
import { clearAuthAndRedirect, computeRecordStatus, fetchWithAuth, resolveAutoChangeMotorDate } from './api';

const mockLocation = { href: '' };
Object.defineProperty(window, 'location', {
    value: mockLocation,
    writable: true
});

global.fetch = vi.fn();

describe('API Library', () => {
    describe('computeRecordStatus', () => {
        it('returns backend status if present (Single Source of Truth)', () => {
            expect(computeRecordStatus({ status: 'FLAGGED' }, 2026)).toBe('FLAGGED');
        });

        it('computes correctly if status is missing', () => {
            expect(computeRecordStatus({ operator_name: '' }, 2026)).toBe('VACANT');
        });

        it('returns REVOKED if explicitly inactive', () => {
            expect(computeRecordStatus({ operator_name: 'John', is_active: false }, 2026)).toBe('REVOKED');
        });

        it('returns REVOKED if issue date is >= 2 years old', () => {
            expect(computeRecordStatus({ operator_name: 'John', issue_date: '2024-01-01T00:00:00' }, 2026)).toBe('REVOKED');
        });

        it('returns FLAGGED if issue date is exactly 1 year old', () => {
            expect(computeRecordStatus({ operator_name: 'John', issue_date: '2025-01-01T00:00:00' }, 2026)).toBe('FLAGGED');
        });

        it('returns ACTIVE if issued in the current year', () => {
            expect(computeRecordStatus({ operator_name: 'John', issue_date: '2026-01-01T00:00:00' }, 2026)).toBe('ACTIVE');
        });
    });

    describe('fetchWithAuth', () => {
        it('intercepts 401 and asks the app shell to show the login page', async () => {
            localStorage.clear();
            localStorage.setItem('token', 'still-here');
            const expired = vi.fn();
            window.addEventListener('pasada:auth-expired', expired);
            vi.mocked(global.fetch).mockResolvedValueOnce({ status: 401 } as Response);
            
            await expect(fetchWithAuth('/test')).rejects.toThrow('Session expired. Please log in again.');
            expect(expired).toHaveBeenCalledTimes(1);
            expect(localStorage.getItem('token')).toBeNull();
            // The sign-out note names the rejected request but stores no token.
            const note = JSON.parse(localStorage.getItem('pasada_session_end') || '{}');
            expect(note.path).toBe('/test');
            expect(note.method).toBe('GET');
            expect(typeof note.at).toBe('string');
            expect(JSON.stringify(note)).not.toContain('still-here');
            window.removeEventListener('pasada:auth-expired', expired);
        });

        it('still signals the login screen when storage removal is blocked', () => {
            const expired = vi.fn();
            window.addEventListener('pasada:auth-expired', expired);
            const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
                throw new Error('storage blocked');
            });

            expect(() => clearAuthAndRedirect()).not.toThrow();
            expect(expired).toHaveBeenCalledTimes(1);

            removeItem.mockRestore();
            window.removeEventListener('pasada:auth-expired', expired);
        });

        it('returns response successfully on 200', async () => {
            const mockResponse = { status: 200, json: () => Promise.resolve({ data: 'ok' }) };
            vi.mocked(global.fetch).mockResolvedValueOnce(mockResponse as unknown as Response);

            const res = await fetchWithAuth('/test');
            expect(res.status).toBe(200);
        });
    });

    describe('resolveAutoChangeMotorDate (Settings toggle default OFF)', () => {
        it('defaults to OFF when never toggled (fresh install, no stored value)', () => {
            expect(resolveAutoChangeMotorDate(null)).toBe(false);
        });

        it('resolves OFF for an explicit stored "false" (user turned it off)', () => {
            expect(resolveAutoChangeMotorDate('false')).toBe(false);
        });

        it('resolves ON only for an explicit stored "true" (user opted in)', () => {
            expect(resolveAutoChangeMotorDate('true')).toBe(true);
        });
    });
});
