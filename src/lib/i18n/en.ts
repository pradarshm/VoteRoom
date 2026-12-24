import type { Dictionary } from "@/lib/i18n/types";

export const en: Dictionary = {
  brand: {
    tagline: "Live Public Polling",
    liveLabel: "LIVE",
  },
  nav: {
    share: "Share",
    language: "Language",
    switchToHindi: "हिंदी",
    switchToEnglish: "EN",
    lightTheme: "Light mode",
    darkTheme: "Dark mode",
    admin: "Admin",
  },
  share: {
    title: "Share this poll",
    subtitle: "Send the canonical poll link or let people scan the QR code.",
    copyLink: "Copy link",
    copied: "Link copied",
    nativeShare: "Share…",
    qrHint: "Scan to open this poll directly",
    close: "Close",
    noTokensNote: "This link never includes personal invitations, sessions, or receipts.",
  },
  status: {
    DRAFT: "Draft",
    SCHEDULED: "Scheduled",
    LIVE: "Live",
    PAUSED: "Paused",
    CLOSED: "Closed",
    ARCHIVED: "Archived",
    UNAVAILABLE: "Unavailable",
  },
  poll: {
    noFeaturedTitle: "No featured poll is active right now",
    noFeaturedBody: "Check back shortly or open a direct poll link shared by the organizer.",
    scheduledTitle: "Voting hasn't opened yet",
    scheduledBody: "This poll will open automatically at the scheduled time shown below.",
    pausedTitle: "Voting is temporarily paused",
    pausedBody: "The organizer has paused voting. Pausing does not extend the closing deadline.",
    closedTitle: "Voting has closed",
    closedBody: "No new votes are accepted. Final counts remain available below.",
    archivedTitle: "This poll is archived",
    archivedBody: "Archived polls are read-only and kept for record.",
    opensAt: "Opens",
    closesAt: "Closes",
    closedAt: "Closed",
    timeRemaining: "Closes in",
    timeUntilOpen: "Opens in",
    totalVotes: "Total accepted votes",
    voteSingular: "vote",
    votePlural: "votes",
    rulesHeading: "Voting rules & privacy notice",
    rulesToggle: "Rules & privacy",
    serverTimeNote: "Deadlines enforced by server time",
    modeStrictIp: "Strict IP (1 per network)",
    modeDeviceBrowser: "Device / Browser (best effort)",
    modeInvitation: "Verified (single-use invite)",
    modeStrictIpNotice:
      "One accepted vote is allowed per observed public IP address per poll. No login required. People sharing Wi-Fi (a hostel, office, or home) may share one IP, and changing networks or mobile carrier IPs can allow another vote. This is an informal poll, not a certified election system.",
    modeDeviceBrowserNotice:
      "Different phones and browsers on the same shared Wi-Fi can each vote independently using a server-issued persistent browser credential (HttpOnly cookie). Switching from Wi-Fi to mobile data does not grant another vote. However, clearing site data, using private browsing, or switching browsers/profiles can issue a new credential — this is best-effort, not guaranteed one vote per physical phone.",
    modeInvitationNotice:
      "Each eligible voter receives one single-use personal invitation code from the organizer. Multiple voters on the same shared Wi-Fi can each vote with their own valid code. Reusing a spent code is blocked even after clearing cookies or changing IP.",
    cookiesBlockedWarning:
      "Cookies appear to be blocked in this browser. Device / Browser voting requires a first-party cookie to prevent duplicate votes. Please allow cookies for this site and refresh before voting.",
    candidatesHeading: "Choose one candidate",
    ballotOrderNote: "Ballot order stays fixed during live updates so buttons never shift.",
    shuffledNote: "Candidate order is fairly shuffled for your session and stays fixed.",
    voteButton: "Vote for {name}",
    selectedLabel: "Selected",
    alreadyVotedLabel: "Vote recorded in this session",
    checkingNetwork: "Checking connection…",
    reconnecting: "Reconnecting to live updates…",
    lastUpdated: "Last updated",
    liveConnected: "Live updates on",
    refreshNow: "Refresh",
    viewRules: "Poll rules",
    privacyLink: "Data use",
    contactLink: "Contact",
    timezoneLabel: "Timezone",
    days: "d",
    hours: "h",
    minutes: "m",
    seconds: "s",
  },
  confirm: {
    title: "Confirm your vote",
    changeChoice: "Change choice",
    finalNotice: "Your vote is final.",
    invitationLabel: "Personal invitation code",
    invitationPlaceholder: "XXXX-XXXX-XXXX-XXXX",
    invitationHint: "Enter the single-use code shared by the organizer. Codes are never linked to your ballot choice.",
    opinionLabel: "Optional opinion / note",
    opinionPlaceholder: "Share a brief thought (plain text only, up to 500 characters)…",
    opinionAdminOnly: "Visible only to poll admins. Saved separately from your selected candidate.",
    opinionModeratedPublic:
      "Saved separately from your vote. If you opt in below, an admin may approve it for public display.",
    opinionPublicConsent: "I allow admins to publish this note publicly after review (it will not show who I voted for).",
    opinionPrivacyNote: "Note: Free text may accidentally reveal your identity.",
    charsRemaining: "characters left",
    verificationLabel: "Security check",
    verificationRetry: "Retry verification",
    cancel: "Cancel",
    submit: "Confirm vote",
    submitting: "Submitting your vote…",
    checkingSaved: "Checking whether your vote was saved…",
    retryCheck: "Check status safely",
    successTitle: "Your vote has been recorded",
    confirmedOnServer: "Confirmed on server",
    successBody: "Thank you for participating. Your vote was saved on the server and totals are refreshing.",
    successSelectionLabel: "Your final selection",
    successReceiptNote: "Your browser holds a temporary poll receipt to unlock post-vote results (if enabled) without linking your identity to your ballot.",
    successDone: "Done",
    privacyLimitsTitle: "Important fairness notice",
    privacyLimitsIp:
      "Clearing cookies, using incognito mode, or switching browsers does NOT grant another vote when your public IP is unchanged. However, shared Wi-Fi can limit multiple people to one vote, and changing networks can change your IP.",
    privacyLimitsDevice:
      "This room uses a persistent first-party browser credential so multiple devices on the same Wi-Fi can vote independently. Staying on the same browser across refreshes, tabs, or Wi-Fi/mobile switches keeps your vote locked. Clearing site data, using private browsing, or switching browsers/profiles can allow a new credential — it is best-effort, not guaranteed one vote per physical phone. For strict verification, organizers should use Verified (invite) mode.",
    privacyLimitsInvite:
      "This poll checks your personal code rather than your IP or browser. The organizer is responsible for issuing one code per eligible person; transferable codes cannot by themselves prove identity.",
  },
  errors: {
    generic: "Something went wrong while processing your request. Please try again.",
    networkError: "Connection lost before confirmation arrived. Checking safely before sending again.",
    duplicateIp:
      "A vote has already been recorded from this network for this poll.",
    duplicateDevice:
      "A vote has already been recorded from this browser for this poll.",
    deviceCredentialRequired:
      "A valid browser voting credential cookie is required for this room. Please enable first-party cookies, refresh this page, and try again.",
    invalidDeviceCredential:
      "Your browser voting credential could not be verified for this room. Please refresh the page and make sure cookies are enabled.",
    duplicateInvitation:
      "This invitation code has already been used for this poll.",
    invalidInvitation:
      "That invitation code is not valid for this poll. Please check for typos.",
    expiredInvitation:
      "This invitation code has expired and can no longer be used.",
    revokedInvitation:
      "This invitation code has been revoked by the organizer.",
    invitationRequired:
      "Please enter your personal invitation code to confirm your vote.",
    pollPaused:
      "Voting is currently paused by the organizer. Please check back soon.",
    pollClosed:
      "The deadline for this poll has passed and voting is now closed.",
    pollNotStarted:
      "This poll has not opened for voting yet.",
    pollArchived:
      "This poll is archived and read-only.",
    pollUnavailable:
      "This poll could not be found or is not currently open to the public.",
    verificationRequired:
      "Please complete the verification check before submitting your vote.",
    verificationFailed:
      "Verification check could not be accepted. Please try again.",
    verificationExpired:
      "The verification check expired. Please complete a fresh check to continue.",
    verificationOutage:
      "The verification service is temporarily unavailable. Your vote was not counted—please try again in a moment.",
    rateLimited:
      "Too many requests from this network right now. Please wait {seconds} seconds and try again.",
    opinionTooLong:
      "Your note exceeds the 500-character limit. Please shorten it and try again.",
    conflictReplay:
      "This confirmation request was already used with different details. Please refresh the page to review your status.",
    ipUnavailable:
      "We could not verify the network address required for strict IP voting. Voting is paused safely until the organizer resolves the proxy configuration.",
    invalidCandidate:
      "The selected candidate does not belong to this poll.",
  },
  results: {
    heading: "Results",
    leaderboardHeading: "Current standings",
    hiddenAfterVotingTitle: "Results unlock after you vote",
    hiddenAfterVotingBody:
      "Vote to receive a browser receipt that unlocks live standings and totals for this poll.",
    hiddenAfterVotingLostReceipt:
      "If you voted on another browser or cleared cookies, this receipt cannot be restored using your IP alone (to protect privacy on shared Wi-Fi).",
    hiddenAfterCloseTitle: "Results are hidden until the poll closes",
    hiddenAfterCloseBody:
      "To avoid influencing voters or revealing timing, all counts, rankings, and candidate activity stay hidden until the closing time.",
    noVotesYet: "No votes have been accepted yet.",
    noLeaderYet: "No leader yet — waiting for the first vote.",
    winnerLabel: "Winner",
    jointWinnersLabel: "Joint winners (Tie)",
    rankLabel: "Rank",
    tiedBadge: "Tied",
    leadMargin: "Leading by {count}",
    tiedForLead: "Tied for the lead",
    roundingNote: "Percentages are shown to one decimal place (100 × candidate votes ÷ total) and may not add up to exactly 100.0% due to rounding.",
    roundingSumLabel: "Sum",
    totalAccepted: "Accepted ballots",
    votesCount: "Votes",
    percentageLabel: "Share",
    afterVotingUnlocked: "Unlocked with your vote receipt",
  },
  activity: {
    heading: "Latest 20 votes",
    subtitle: "Newest accepted votes first, showing only the candidate and coarse time.",
    emptyTitle: "Waiting for the first vote",
    emptyBody: "Once accepted votes arrive, the latest 20 choices will appear here in real time.",
    delayedTitle: "Delayed grouped activity",
    delayedBody:
      "To reduce timing inference, this poll shows grouped vote counts per time window instead of individual latest votes.",
    disabledTitle: "Activity feed disabled",
    disabledBody: "The organizer turned off the public activity feed for this poll.",
    hiddenWithResults: "Activity is hidden while results are hidden for your view.",
    justNow: "Just now",
    fewMinutesAgo: "A few minutes ago",
    aboutTenMinutesAgo: "About 10 minutes ago",
    withinHour: "Within the last hour",
    earlierToday: "Earlier today",
    earlier: "Earlier",
    groupedWindowLabel: "votes recorded in this window",
  },
  opinions: {
    publicHeading: "Approved community notes",
    publicSubtitle: "Opt-in comments approved by admins. Stored separately from ballots and never linked to a candidate.",
    emptyPublic: "No approved public notes yet.",
    anonymousLabel: "Participant note",
  },
  footer: {
    disclaimer:
      "VoteRoom powers informal opinion polls and community contests. It is not a certified government or statutory election system.",
    rules: "Poll rules",
    dataUse: "Data use & privacy",
    contact: "Contact organizer",
    dataUseBody:
      "Ballots, eligibility keys (keyed HMAC-SHA-256 digests), invitations, and optional opinions are stored in separate database tables so choices are not joined to voter identifiers. Eligibility digests are kept only to enforce duplicate limits and are eligible for scheduled deletion after a poll closes.",
    poweredBy: "Powered by",
  },
};
