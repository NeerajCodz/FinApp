import { useEffect } from 'react';
import { usePathname } from 'expo-router';
import { useConvex, useConvexConnectionState, useQuery } from 'convex/react';
import { api } from '@convex/_generated/api';
import { crashLive, crashReporter, installCrashHandlers } from '@/lib/crash';

installCrashHandlers();

/** Sends queued crash reports to Convex, records screen breadcrumbs and the backend version. */
export function CrashReporting() {
  const convex = useConvex();
  const pathname = usePathname();
  const connection = useConvexConnectionState();
  const backend = useQuery(api.system.info, {});

  useEffect(() => {
    crashReporter.setSender((payload) => convex.mutation(api.admin.crashes.report, payload));
    return () => crashReporter.setSender(null);
  }, [convex]);
  useEffect(() => {
    crashLive.route = pathname ?? '';
    if (pathname) crashReporter.breadcrumb('nav', pathname);
  }, [pathname]);
  useEffect(() => {
    const online = connection.isWebSocketConnected;
    if (online !== crashLive.online) crashReporter.breadcrumb('net', online ? 'online' : 'offline');
    crashLive.online = online;
    if (online) void crashReporter.flush();
  }, [connection.isWebSocketConnected]);
  useEffect(() => {
    crashLive.backend = backend ?? null;
  }, [backend]);
  return null;
}
