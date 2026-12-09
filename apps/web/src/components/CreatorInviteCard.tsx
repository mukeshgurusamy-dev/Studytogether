import { useState } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, Link2, Sparkles, X } from 'lucide-react';

const PASSCODE_STORAGE_PREFIX = 'st_creator_room_pass_';

export function saveCreatorRoomPasscode(roomId: string, passcode: string): void {
  if (!roomId || !passcode) return;
  try {
    localStorage.setItem(`${PASSCODE_STORAGE_PREFIX}${roomId}`, passcode);
  } catch {
    // Ignore storage quota / private-browsing errors
  }
}

export function getCreatorRoomPasscode(roomId: string): string {
  if (!roomId) return '';
  try {
    return localStorage.getItem(`${PASSCODE_STORAGE_PREFIX}${roomId}`) ?? '';
  } catch {
    return '';
  }
}

interface CreatorInviteCardProps {
  roomId: string;
  roomTitle?: string;
  variant?: 'popover' | 'panel';
  onClose?: () => void;
}

export default function CreatorInviteCard({
  roomId,
  roomTitle,
  variant = 'panel',
  onClose,
}: CreatorInviteCardProps) {
  const joinUrl = `${window.location.origin}/join/${roomId}`;
  const [passcode, setPasscode] = useState<string>(() => getCreatorRoomPasscode(roomId));
  const [draftPass, setDraftPass] = useState('');
  const [editingPass, setEditingPass] = useState(false);
  const [showPasscode, setShowPasscode] = useState(true);
  const [copied, setCopied] = useState<'link' | 'pass' | 'all' | null>(null);

  const handleCopy = async (text: string, which: 'link' | 'pass' | 'all') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      window.setTimeout(() => {
        setCopied((curr) => (curr === which ? null : curr));
      }, 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSaveManualPass = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftPass.trim();
    if (trimmed.length !== 6) return;
    saveCreatorRoomPasscode(roomId, trimmed);
    setPasscode(trimmed);
    setDraftPass('');
    setEditingPass(false);
  };

  const fullInviteText = passcode
    ? `Join "${roomTitle || 'StudyTogether Classroom'}" on StudyTogether\nLink: ${joinUrl}\nPassword: ${passcode}`
    : `Join "${roomTitle || 'StudyTogether Classroom'}" on StudyTogether\nLink: ${joinUrl}`;

  const containerClass =
    variant === 'popover'
      ? 'absolute right-0 top-10 z-50 w-80 overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white shadow-xl'
      : 'overflow-hidden rounded-xl border border-[#E2DFD7] bg-white shadow-xs';

  return (
    <div className={containerClass}>
      {/* Stylish Studio Ink Header */}
      <div className="flex items-center justify-between bg-gradient-to-r from-[#18181B] via-[#1E293B] to-[#1D4ED8] px-3.5 py-2.5 text-white">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/15 backdrop-blur-xs">
            <KeyRound className="h-3.5 w-3.5 text-blue-200" />
          </span>
          <div className="min-w-0">
            <p className="font-display text-xs font-semibold leading-tight">Class Access</p>
            <p className="truncate text-[10px] text-blue-100/80">
              {roomTitle ? roomTitle : `Room ${roomId.slice(0, 8)}`}
            </p>
          </div>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            title="Close"
            className="rounded-md p-1 text-white/75 hover:bg-white/15 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="space-y-2.5 bg-[#F8F7F4]/60 p-3 text-xs">
        {/* Class Link */}
        <div className="rounded-lg border border-[#E2DFD7] bg-white p-2.5">
          <div className="mb-1 flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
              <Link2 className="h-3 w-3 text-[#2563EB]" />
              Class Join Link
            </span>
            <button
              type="button"
              onClick={() => void handleCopy(joinUrl, 'link')}
              className={`inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                copied === 'link'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-[#F1EFEA] text-[#18181B] hover:bg-[#E2DFD7]'
              }`}
            >
              {copied === 'link' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied === 'link' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="font-mono-code truncate rounded bg-[#F8F7F4] px-2 py-1 text-[11px] text-[#18181B]">
            {joinUrl}
          </p>
        </div>

        {/* Room Password */}
        <div className="rounded-lg border border-[#E2DFD7] bg-white p-2.5">
          <div className="mb-1 flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#71717A]">
              <KeyRound className="h-3 w-3 text-[#2563EB]" />
              6-Char Password
            </span>
            {passcode && !editingPass && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowPasscode((v) => !v)}
                  title={showPasscode ? 'Hide password' : 'Show password'}
                  className="cursor-pointer rounded p-1 text-[#71717A] hover:bg-[#F1EFEA] hover:text-[#18181B]"
                >
                  {showPasscode ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy(passcode, 'pass')}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold transition ${
                    copied === 'pass'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-[#F1EFEA] text-[#18181B] hover:bg-[#E2DFD7]'
                  }`}
                >
                  {copied === 'pass' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied === 'pass' ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
          </div>

          {passcode && !editingPass ? (
            <div className="flex items-center justify-between rounded bg-[#EFF6FF]/70 px-2.5 py-1.5 border border-[#2563EB]/15">
              <span className="font-mono-code text-sm font-bold tracking-[0.26em] text-[#18181B]">
                {showPasscode ? passcode : '••••••'}
              </span>
              <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#2563EB] border border-[#2563EB]/20">
                Case-sensitive
              </span>
            </div>
          ) : (
            <form onSubmit={handleSaveManualPass} className="flex items-center gap-1.5">
              <input
                value={draftPass}
                onChange={(e) => setDraftPass(e.target.value)}
                maxLength={6}
                minLength={6}
                required
                placeholder="Save 6-char key"
                className="font-mono-code min-w-0 flex-1 rounded border border-[#E2DFD7] bg-[#F8F7F4] px-2 py-1 text-xs tracking-widest focus:border-[#2563EB] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                className="cursor-pointer rounded bg-[#18181B] px-2 py-1 text-[10px] font-semibold text-white hover:bg-[#27272A]"
              >
                Save
              </button>
              {editingPass && (
                <button
                  type="button"
                  onClick={() => setEditingPass(false)}
                  className="cursor-pointer rounded border border-[#E2DFD7] px-1.5 py-1 text-[10px] text-[#52525B]"
                >
                  Cancel
                </button>
              )}
            </form>
          )}
        </div>

        {/* One-Click Full Invite Copy */}
        <button
          type="button"
          onClick={() => void handleCopy(fullInviteText, 'all')}
          className={`flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
            copied === 'all'
              ? 'bg-emerald-600 text-white'
              : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
          }`}
        >
          {copied === 'all' ? (
            <>
              <Check className="h-3.5 w-3.5" /> Copied Link &amp; Password!
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" /> Copy Full Class Invite
            </>
          )}
        </button>
      </div>
    </div>
  );
}
