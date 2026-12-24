"use client";

import React, { useState } from "react";
import { Globe, KeyRound, Lock, Shield, Smartphone } from "lucide-react";

export type VotingModeValue = "STRICT_IP" | "DEVICE_BROWSER" | "INVITATION";

interface VotingModeSelectorProps {
  value: VotingModeValue;
  onChange: (next: VotingModeValue) => void;
  disabled?: boolean;
  compact?: boolean;
  onDuplicateRoom?: () => void;
}

const MODE_OPTIONS: Array<{
  value: VotingModeValue;
  icon: typeof Shield;
  badgeEn: string;
  badgeHi: string;
  titleEn: string;
  titleHi: string;
  ruleEn: string;
  ruleHi: string;
  sharedWifiEn: string;
  sharedWifiHi: string;
  limitEn: string;
  limitHi: string;
}> = [
  {
    value: "STRICT_IP",
    icon: Shield,
    badgeEn: "Default",
    badgeHi: "डिफ़ॉल्ट",
    titleEn: "Strict IP Based Voting",
    titleHi: "सख़्त IP आधारित वोटिंग",
    ruleEn: "One accepted vote per observed public IP per room.",
    ruleHi: "प्रति पब्लिक IP पते पर इस रूम में केवल 1 वोट।",
    sharedWifiEn: "Two phones on same Wi-Fi → 1 accepted vote total.",
    sharedWifiHi: "एक ही वाई-फ़ाई पर 2 फ़ोन → कुल 1 स्वीकृत वोट।",
    limitEn:
      "Clearing cookies/incognito does not bypass it. Shared Wi-Fi shares one limit; changing networks can change IP.",
    limitHi:
      "कुकी मिटाने या इनकॉग्निटो से बाईपास नहीं होता। साझा वाई-फ़ाई पर एक सीमा लागू होती है; नेटवर्क बदलने पर IP बदल सकता है।",
  },
  {
    value: "DEVICE_BROWSER",
    icon: Smartphone,
    badgeEn: "Best effort",
    badgeHi: "बेस्ट एफ़र्ट",
    titleEn: "Device / Browser Based Voting",
    titleHi: "डिवाइस / ब्राउज़र आधारित वोटिंग",
    ruleEn: "One vote per persistent server-issued browser credential (HttpOnly cookie) per room.",
    ruleHi: "प्रति सर्वर-जारी ब्राउज़र क्रेडेंशियल (HttpOnly कुकी) पर 1 वोट।",
    sharedWifiEn: "Two phones on same Wi-Fi → 2 accepted votes (separate credentials).",
    sharedWifiHi: "एक ही वाई-फ़ाई पर 2 फ़ोन → 2 स्वीकृत वोट (अलग-अलग ब्राउज़र)।",
    limitEn:
      "Switching Wi-Fi → mobile data stays locked. Clearing site data, private browsing, or switching browsers can yield a new credential (not guaranteed 1 per physical phone).",
    limitHi:
      "वाई-फ़ाई → मोबाइल डेटा बदलने पर भी लॉक रहता है। साइट डेटा मिटाने, प्राइवेट ब्राउज़िंग या दूसरा ब्राउज़र इस्तेमाल करने से नया क्रेडेंशियल मिल सकता है।",
  },
  {
    value: "INVITATION",
    icon: KeyRound,
    badgeEn: "Single-use invite",
    badgeHi: "एक-बार इनवाइट",
    titleEn: "Verified Voting (Invite Code)",
    titleHi: "सत्यापित वोटिंग (इनवाइट कोड)",
    ruleEn: "One vote per valid, room-specific single-use invitation code.",
    ruleHi: "प्रति वैध, रूम-विशेष एक-बार इनवाइट कोड पर 1 वोट।",
    sharedWifiEn: "Two phones on same Wi-Fi → 2 accepted votes (two different codes).",
    sharedWifiHi: "एक ही वाई-फ़ाई पर 2 फ़ोन → 2 स्वीकृत वोट (2 अलग कोड)।",
    limitEn:
      "Spent codes fail even after clearing cookies or changing IP. Organizer must issue one code per eligible person.",
    limitHi:
      "इस्तेमाल किया हुआ कोड कुकी मिटाने या IP बदलने पर भी नहीं चलता। आयोजक को हर पात्र व्यक्ति को 1 कोड देना होता है।",
  },
];

export function VotingModeSelector({
  value,
  onChange,
  disabled = false,
  compact = false,
  onDuplicateRoom,
}: VotingModeSelectorProps) {
  const [lang, setLang] = useState<"en" | "hi">("en");
  const isHi = lang === "hi";

  return (
    <section aria-labelledby="voting-security-mode-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3
            id="voting-security-mode-heading"
            className="text-xs font-semibold uppercase tracking-wider text-ink-primary"
          >
            {isHi ? "वोटिंग सुरक्षा मोड" : "Voting Security Mode"}
          </h3>
          <p className="mt-0.5 text-[11px] text-ink-muted">
            {isHi
              ? "प्रकाशन (Publish) के बाद यह मोड स्थायी रूप से लॉक हो जाता है।"
              : "Choose independently per room. Locked permanently after publication (even if scheduled or paused)."}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setLang((l) => (l === "en" ? "hi" : "en"))}
          className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-line-subtle bg-surface-muted px-2.5 text-[11px] font-semibold text-ink-secondary hover:border-accent hover:text-ink-primary"
        >
          <Globe className="h-3 w-3 text-accent" />
          {isHi ? "English" : "हिंदी"}
        </button>
      </div>

      {disabled && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-warning/40 bg-warning/10 px-3 py-2 text-[11px] text-ink-primary">
          <span className="inline-flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-warning" />
            {isHi
              ? "प्रकाशन के बाद मोड बदला नहीं जा सकता।"
              : "Voting mode is locked after publication."}
          </span>
          {onDuplicateRoom && (
            <button
              type="button"
              onClick={onDuplicateRoom}
              className="rounded-md bg-accent px-2.5 py-1 text-[11px] font-semibold text-accent-ink hover:bg-accent-hover"
            >
              {isHi ? "नए रूम के रूप में डुप्लिकेट करें" : "Duplicate as new room"}
            </button>
          )}
        </div>
      )}

      <div
        role="radiogroup"
        aria-labelledby="voting-security-mode-heading"
        className={`grid grid-cols-1 gap-2.5 ${compact ? "" : "lg:grid-cols-3"}`}
      >
        {MODE_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const selected = value === opt.value;
          return (
            <label
              key={opt.value}
              className={`relative flex cursor-pointer flex-col rounded-card border p-3.5 transition ${
                disabled ? "cursor-not-allowed opacity-75" : ""
              } ${
                selected
                  ? "border-accent bg-accent/10 ring-1 ring-accent/35"
                  : "border-line-subtle bg-surface-muted/60 hover:border-line-strong"
              }`}
            >
              <input
                type="radio"
                name="voting-security-mode"
                value={opt.value}
                checked={selected}
                disabled={disabled}
                onChange={() => onChange(opt.value)}
                className="sr-only"
              />
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      selected
                        ? "bg-accent text-accent-ink"
                        : "bg-surface text-accent border border-line-subtle"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div>
                    <span className="block text-xs font-bold text-ink-primary">
                      {isHi ? opt.titleHi : opt.titleEn}
                    </span>
                    <span
                      className={`mt-0.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        opt.value === "DEVICE_BROWSER"
                          ? "bg-live/15 text-live"
                          : opt.value === "INVITATION"
                            ? "bg-accent/20 text-accent"
                            : "bg-surface text-ink-muted border border-line-subtle"
                      }`}
                    >
                      {isHi ? opt.badgeHi : opt.badgeEn}
                    </span>
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className={`mt-1 h-4 w-4 shrink-0 rounded-full border-2 ${
                    selected
                      ? "border-accent bg-accent shadow-[inset_0_0_0_3px_var(--surface)]"
                      : "border-line-strong bg-transparent"
                  }`}
                />
              </div>

              <p className="mt-2.5 text-[11px] font-medium leading-relaxed text-ink-primary">
                {isHi ? opt.ruleHi : opt.ruleEn}
              </p>
              <p className="mt-1.5 rounded-lg bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-accent">
                {isHi ? opt.sharedWifiHi : opt.sharedWifiEn}
              </p>
              <p className="mt-1.5 text-[10px] leading-relaxed text-ink-muted">
                {isHi ? opt.limitHi : opt.limitEn}
              </p>
            </label>
          );
        })}
      </div>
    </section>
  );
}
