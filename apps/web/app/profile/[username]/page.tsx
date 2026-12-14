import type { Metadata } from 'next';
import { cache } from 'react';
import { ConvexHttpClient } from 'convex/browser';
import { notFound } from 'next/navigation';
import { api } from '@convex/_generated/api';
import PersonPageClient from './PersonPageClient';

const validUsername = /^[a-z0-9_]{3,32}$/;

const loadPublicProfile = cache(async (handle: string) => {
  const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL?.trim();
  if (!convexUrl) {
    return { profile: null, profileUnavailable: true };
  }

  try {
    const client = new ConvexHttpClient(convexUrl);
    const result = await client.query(api.users.queries.publicProfile, { username: handle });
    const profile = result?.username === handle ? { ...result, username: handle } : null;
    return { profile, profileUnavailable: false };
  } catch {
    return { profile: null, profileUnavailable: true };
  }
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username: routeUsername } = await params;
  const handle = routeUsername.replace(/^@+/, '').trim().toLowerCase();
  if (!validUsername.test(handle)) {
    return { title: 'Profile not found' };
  }

  const { profile, profileUnavailable } = await loadPublicProfile(handle);
  if (profile) {
    const displayName = profile.displayName?.trim();
    return {
      title: displayName ? `${displayName} (@${profile.username})` : `@${profile.username}`,
    };
  }

  return {
    title: profileUnavailable ? `@${handle}` : 'Profile not found',
  };
}

export default async function PublicProfilePage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username: routeUsername } = await params;
  const handle = routeUsername.replace(/^@+/, '').trim().toLowerCase();
  if (!validUsername.test(handle)) notFound();

  const { profile, profileUnavailable } = await loadPublicProfile(handle);
  return (
    <PersonPageClient handle={handle} profile={profile} profileUnavailable={profileUnavailable} />
  );
}
