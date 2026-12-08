'use client';

import { useState } from 'react';

import { Link, useRouter } from '@tanstack/react-router';

import { m } from '../paraglide/messages';
import { updateNotificationPreference } from '../server/settings';

import type {
  StarterNotificationChannel,
  StarterUpdateNotificationPreferenceBody,
} from '../server/settings';
import { Checkbox } from '@/components/ui/checkbox';
import {
  reconcileCommittedAction,
  toastActionError,
  toastActionSuccess,
} from '@/lib/action-toast';
import type { BoardUser, NotificationPreference } from '@cavuno/board';

type StarterNotificationPreference = Omit<NotificationPreference, 'channel'> & {
  channel: StarterNotificationChannel;
};

const CHANNEL_LABELS = {
  messageEmails: {
    title: m.notificationSettings_messageEmailsTitle,
    description: m.notificationSettings_messageEmailsDescription,
  },
  applicationEmails: {
    title: m.notificationSettings_applicationEmailsTitle,
    description: m.notificationSettings_applicationEmailsDescription,
  },
  recommendedJobEmails: {
    title: m.notificationSettings_recommendedJobEmailsTitle,
    description: m.notificationSettings_recommendedJobEmailsDescription,
  },
  reminderEmails: {
    title: m.notificationSettings_reminderEmailsTitle,
    description: m.notificationSettings_reminderEmailsDescription,
  },
  // Its description is a link to the alerts page (below).
  jobAlertEmails: {
    title: m.accountShell_jobAlertsNav,
    description: m.notificationSettings_jobAlertsLink,
  },
} satisfies Record<
  StarterNotificationChannel,
  { title: () => string; description: () => string }
>;

/**
 * Employers share the message and application channels but receive
 * different emails on them: `applicationEmails` is the "a candidate applied
 * to your company's job" email. Job recommendations are candidate-only.
 */
const EMPLOYER_CHANNEL_LABELS = {
  messageEmails: {
    title: m.notificationSettings_messageEmailsTitle,
    description: m.notificationSettings_employerMessageEmailsDescription,
  },
  applicationEmails: {
    title: m.notificationSettings_employerApplicationEmailsTitle,
    description: m.notificationSettings_employerApplicationEmailsDescription,
  },
} satisfies Partial<
  Record<
    StarterNotificationChannel,
    { title: () => string; description: () => string }
  >
>;

function channelLabel(
  channel: StarterNotificationChannel,
  role: BoardUser['role'],
) {
  if (
    role === 'employer' &&
    (channel === 'messageEmails' || channel === 'applicationEmails')
  ) {
    return EMPLOYER_CHANNEL_LABELS[channel];
  }
  return CHANNEL_LABELS[channel];
}

/** The order on both kinds of board. */
const CHANNEL_ORDER: readonly StarterNotificationChannel[] = [
  'messageEmails',
  'applicationEmails',
  'recommendedJobEmails',
  'jobAlertEmails',
  'reminderEmails',
];

/** Anchors other pages link to. */
function rowId(channel: StarterNotificationChannel): string | undefined {
  if (channel === 'recommendedJobEmails') return 'job-match-emails';
  if (channel === 'jobAlertEmails') return 'job-alerts';
  return undefined;
}

function isKnownChannel(
  channel: string,
): channel is StarterNotificationChannel {
  return Object.hasOwn(CHANNEL_LABELS, channel);
}

/**
 * Email notification toggles — one checkbox per channel over
 * `board.me.notificationPreferences` (retrieve / update). Each toggle
 * PUTs immediately and refreshes.
 */
export function NotificationSettings({
  preferences,
  role = 'candidate',
  recommendedJobEmailsEnabled = true,
  jobAlertsEnabled = true,
  updatePreference = updateNotificationPreference,
}: {
  preferences: StarterNotificationPreference[];
  /** The signed-in account's role; employers get no job-seeker channels. */
  role?: BoardUser['role'];
  recommendedJobEmailsEnabled?: boolean;
  /** The board has job alerts on: a job seeker gets a row to manage them. */
  jobAlertsEnabled?: boolean;
  updatePreference?: (options: {
    data: StarterUpdateNotificationPreferenceBody;
  }) => ReturnType<typeof updateNotificationPreference>;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const isCandidate = role !== 'employer';
  // A channel the Board API adds later has no label here yet: skip it
  // rather than fail the page. Job matches and Job alerts show only to job
  // seekers on a board that has them on; the API lists Job alerts only
  // while the person has an alert.
  const visiblePreferences = preferences
    .filter(
      (pref) =>
        isKnownChannel(pref.channel) &&
        !(
          pref.channel === 'recommendedJobEmails' &&
          !(isCandidate && recommendedJobEmailsEnabled)
        ) &&
        !(
          pref.channel === 'jobAlertEmails' &&
          !(isCandidate && jobAlertsEnabled)
        ),
    )
    .sort(
      (a, b) =>
        CHANNEL_ORDER.indexOf(a.channel) - CHANNEL_ORDER.indexOf(b.channel),
    );

  return (
    <div className="space-y-3">
      <ul className="divide-border divide-y" data-test="notification-settings">
        {visiblePreferences.map((pref) => {
          const label = channelLabel(pref.channel, role);
          const disabled = pending === pref.channel;
          return (
            <li
              key={pref.channel}
              id={rowId(pref.channel)}
              className="flex items-center justify-between gap-4 py-3"
            >
              <div>
                <p className="font-medium">{label.title()}</p>
                {/* The switch turns every job alert email off or back on;
                    each alert keeps its own settings on the alerts page. */}
                {pref.channel === 'jobAlertEmails' ? (
                  <Link
                    to="/me/alerts"
                    className="text-muted-foreground hover:text-foreground text-sm underline"
                  >
                    {label.description()}
                  </Link>
                ) : (
                  <p className="text-muted-foreground text-sm">
                    {label.description()}
                  </p>
                )}
              </div>
              <Checkbox
                className="shrink-0"
                aria-label={label.title()}
                checked={pref.subscribed}
                disabled={disabled}
                onCheckedChange={async (isSelected) => {
                  setPending(pref.channel);
                  try {
                    await updatePreference({
                      data: {
                        channel: pref.channel,
                        subscribed: isSelected,
                      },
                    });
                  } catch {
                    void toastActionError();
                    setPending(null);
                    return;
                  }
                  void toastActionSuccess();
                  await reconcileCommittedAction(() => router.invalidate());
                  setPending(null);
                }}
              />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
