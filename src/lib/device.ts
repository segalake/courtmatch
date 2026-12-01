/**
 * Phone integrations: calendar, local notifications.
 * Every call is wrapped so the app keeps working if a permission is denied
 * or a module is unavailable (e.g. Expo Go, web).
 */
import { Alert, Platform } from 'react-native';
import * as Calendar from 'expo-calendar/legacy';
import * as Notifications from 'expo-notifications';
import type { Court, Match, Player } from './types';

export async function addMatchToCalendar(match: Match, opponent: Player, court: Court | undefined): Promise<string | undefined> {
  const start = new Date(match.start);
  const end = new Date(start.getTime() + match.durationMin * 60000);
  const details = {
    title: `🎾 Tennis vs ${opponent.name}`,
    startDate: start,
    endDate: end,
    location: court ? `${court.name} (${court.surface}${court.indoor ? ', indoor' : ''})` : undefined,
    notes: 'Scheduled by CourtMatch. Open the app to confirm, reschedule or submit the score.',
    alarms: [{ relativeOffset: -24 * 60 }, { relativeOffset: -120 }],
  };
  try {
    // System sheet: no permission needed, user picks the calendar and taps Add.
    const res = await Calendar.createEventInCalendarAsync(details);
    if (res.action !== 'canceled' && res.id) return res.id;
    if (res.action === 'canceled') return undefined;
  } catch {
    // fall through to direct insert
  }
  try {
    const { status } = await Calendar.requestCalendarPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Calendar', 'Calendar permission was not granted.');
      return undefined;
    }
    let calendarId: string | undefined;
    if (Platform.OS === 'ios') calendarId = (await Calendar.getDefaultCalendarAsync()).id;
    else {
      const cals = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
      calendarId = (cals.find((c) => c.isPrimary && c.allowsModifications) ?? cals.find((c) => c.allowsModifications))?.id;
    }
    if (!calendarId) throw new Error('No writable calendar');
    const id = await Calendar.createEventAsync(calendarId, details);
    Alert.alert('Added to calendar', `${details.title} with reminders 1 day and 2 hours before.`);
    return id;
  } catch (e) {
    Alert.alert('Calendar', `Could not add the event: ${(e as Error).message}`);
    return undefined;
  }
}

export async function removeCalendarEvent(eventId: string) {
  try {
    await Calendar.deleteEventAsync(eventId);
  } catch {
    // event may have been deleted by the user
  }
}

let notificationsReady = false;

export async function ensureNotifications(): Promise<boolean> {
  if (notificationsReady) return true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
    });
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('matches', { name: 'Matches', importance: Notifications.AndroidImportance.HIGH });
    }
    const cur = await Notifications.getPermissionsAsync();
    const final = cur.granted ? cur : await Notifications.requestPermissionsAsync();
    notificationsReady = final.granted;
    return final.granted;
  } catch {
    return false;
  }
}

/** Reminders 24h and 2h before the match. Returns scheduled ids. */
export async function scheduleMatchReminders(match: Match, opponent: Player, court?: Court): Promise<string[]> {
  if (!(await ensureNotifications())) return [];
  const ids: string[] = [];
  const start = new Date(match.start).getTime();
  for (const [hours, label] of [[24, 'tomorrow'], [2, 'in 2 hours']] as const) {
    const at = new Date(start - hours * 3600000);
    if (at.getTime() <= Date.now()) continue;
    try {
      ids.push(await Notifications.scheduleNotificationAsync({
        content: {
          title: `Match ${label} 🎾`,
          body: `vs ${opponent.name}${court ? ` at ${court.name}` : ''}. Tap to view, check weather or cancel.`,
          data: { matchId: match.id },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: 'matches' },
      }));
    } catch {
      // ignore
    }
  }
  return ids;
}

export async function notifyNow(title: string, body: string, data: Record<string, unknown> = {}) {
  if (!(await ensureNotifications())) return;
  try {
    await Notifications.scheduleNotificationAsync({ content: { title, body, data }, trigger: null });
  } catch {
    // ignore
  }
}

/**
 * Expo push token for server-sent notifications (invitations, confirmations…).
 * Needs a real device and an EAS project id (app.json → extra.eas.projectId, set by
 * `eas init`). Android in Expo Go cannot receive remote push; use a development build.
 */
export async function getPushToken(): Promise<string | null> {
  try {
    if (Platform.OS === 'web') return null;
    const Device = await import('expo-device');
    if (!Device.isDevice) return null;
    if (!(await ensureNotifications())) return null;
    const Constants = (await import('expo-constants')).default;
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return null;
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch {
    return null;
  }
}
