"use client";

import { formatDistanceToNow } from "date-fns";
import { id as localeId } from "date-fns/locale";
import { Badge, Button, Card, Icon, IconButton, IconLinkButton, LinkButton } from "velune-ui";

export type OtpData = {
  id: string;
  category: string;
  otp_code: string;
  received_at: string | null;
  expires_at: string | null;
  is_read: boolean;
  receiver_email: string;
};

type OtpProps = {
  otp: OtpData;
  copied: boolean;
  onCopy: () => void;
  onOpenLink: () => void;
};

// Netflix codes stop working after about 15 minutes.
const VALID_MINUTES = 15;

// Some emails carry a verification link instead of a code.
const isLink = (otp: OtpData) => otp.otp_code.startsWith("http");

// Minutes the code still works, 0 when expired. received_at is null while the write is pending.
function minutesLeft(otp: OtpData) {
  if (!otp.received_at) return VALID_MINUTES;
  const age = (new Date().getTime() - new Date(otp.received_at).getTime()) / 60000;
  return Math.max(0, Math.ceil(VALID_MINUTES - age));
}

function receivedAgo(otp: OtpData) {
  return otp.received_at ? formatDistanceToNow(new Date(otp.received_at), { addSuffix: true, locale: localeId }) : "baru saja";
}

function deletedIn(expiresAt: string) {
  const minutes = Math.max(0, Math.round((new Date(expiresAt).getTime() - new Date().getTime()) / 60000));
  return `${Math.floor(minutes / 60)}j ${minutes % 60}m`;
}

// The newest OTP, as the biggest thing on the page.
export function OtpHero({ otp, copied, onCopy, onOpenLink }: OtpProps) {
  const left = minutesLeft(otp);
  return (
    <Card className="flex flex-col gap-5 md:p-7">
      <div className="flex flex-wrap items-center gap-2">
        <Badge mono uppercase className="bg-accent-soft text-accent">{otp.category}</Badge>
        {left === 0 && <Badge mono uppercase>Kedaluwarsa</Badge>}
        <span className="ml-auto font-mono text-xs text-muted">{receivedAgo(otp)}</span>
      </div>

      {isLink(otp) ? (
        <LinkButton
          href={otp.otp_code}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onOpenLink}
          variant="primary"
          size="lg"
          fullWidth
          leftIcon={<Icon name="external" />}
        >
          Buka Link Verifikasi
        </LinkButton>
      ) : (
        <div className="flex flex-col md:flex-row md:items-center gap-3 md:gap-4">
          <div className="flex-1 min-w-0 rounded-xl border border-line bg-canvas px-6 py-4 text-center md:text-left">
            <span
              className={`font-mono font-bold tabular-nums ${left === 0 ? "text-muted" : ""} ${
                otp.otp_code.length > 8 ? "text-xl break-all" : "text-4xl md:text-5xl tracking-[0.25em] -mr-[0.25em]"
              }`}
            >
              {otp.otp_code}
            </span>
          </div>
          <Button
            variant="primary"
            size="lg"
            onClick={onCopy}
            leftIcon={<Icon name={copied ? "check" : "copy"} />}
            className={`w-full md:w-auto ${copied ? "bg-none bg-success" : ""}`}
          >
            {copied ? "Tersalin" : "Salin Kode"}
          </Button>
        </div>
      )}

      <div className="flex flex-col md:flex-row md:justify-between gap-2 font-mono text-xs text-muted">
        <span className="flex items-center gap-1.5 min-w-0">
          <Icon name="mail" size={16} /> <span className="truncate">{otp.receiver_email}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <Icon name="clock" size={16} />
          {left > 0 ? `Berlaku ~${left} mnt` : "Tidak berlaku lagi"}
          {otp.expires_at && ` · auto-hapus ${deletedIn(otp.expires_at)}`}
        </span>
      </div>
    </Card>
  );
}

// One earlier OTP in the history list.
export function OtpRow({ otp, copied, onCopy, onOpenLink }: OtpProps) {
  return (
    <li className="flex items-center gap-3 py-2.5 pl-5 pr-2">
      <div className="flex-1 min-w-0">
        <p className={`font-mono font-bold tabular-nums ${isLink(otp) ? "text-sm" : "text-base md:text-lg tracking-widest break-all"} ${minutesLeft(otp) === 0 ? "text-muted" : ""}`}>
          {isLink(otp) ? "Link verifikasi" : otp.otp_code}
        </p>
        <p className="text-xs text-muted">{otp.category}</p>
      </div>
      <span className="font-mono text-xs text-muted text-right">{receivedAgo(otp)}</span>
      {isLink(otp) ? (
        <IconLinkButton href={otp.otp_code} target="_blank" rel="noopener noreferrer" onClick={onOpenLink} variant="ghost" label="Buka link verifikasi">
          <Icon name="external" />
        </IconLinkButton>
      ) : (
        <IconButton variant="ghost" label={copied ? "Tersalin" : `Salin ${otp.otp_code}`} onClick={onCopy}>
          <span className={copied ? "text-success" : "text-muted"}><Icon name={copied ? "check" : "copy"} /></span>
        </IconButton>
      )}
    </li>
  );
}
