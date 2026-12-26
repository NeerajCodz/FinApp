import React, { useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import {
  SocialPersonRow,
  type IncomingInvitation,
  type SocialProfileSummary,
} from '@finapp/ui/finance';
import { describeSyncError } from '@finapp/ui/finance/sync-errors';
import { Pressable, Sheet, Text, useTheme } from '@finapp/ui/native';

type RequestRow = { requestId: string; user: SocialProfileSummary; createdAt: number };
type Requests = { incoming: readonly RequestRow[]; outgoing: readonly RequestRow[] };

type RequestsSheetProps = {
  visible: boolean;
  onClose: () => void;
  requests?: Requests;
  invitations?: readonly IncomingInvitation[];
  requestsLoading: boolean;
  invitationsLoading: boolean;
  requestsError?: string;
  invitationsError?: string;
  onRespondToRequest: (id: string, response: 'accept' | 'decline') => Promise<void>;
  onCancelRequest: (id: string) => Promise<void>;
  onRespondToInvitation: (id: string, response: 'accept' | 'decline') => Promise<void>;
};

function RequestAction({
  label,
  subject,
  primary,
  busy,
  disabled,
  onPress,
}: {
  label: string;
  subject: string;
  primary?: boolean;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const { tokens } = useTheme();
  const color = disabled
    ? tokens.controlDisabledForeground
    : primary
      ? tokens.primaryForeground
      : tokens.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${subject}`}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minWidth: 48,
        minHeight: 48,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 10,
        backgroundColor: primary
          ? disabled
            ? tokens.controlDisabledBackground
            : tokens.primary
          : pressed
            ? tokens.surfaceRaised
            : 'transparent',
        opacity: primary && pressed ? 0.8 : 1,
      })}
    >
      <Text style={{ color, fontSize: 13, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

export function RequestsSheet({
  visible,
  onClose,
  requests,
  invitations,
  requestsLoading,
  invitationsLoading,
  requestsError,
  invitationsError,
  onRespondToRequest,
  onCancelRequest,
  onRespondToInvitation,
}: RequestsSheetProps) {
  const { tokens } = useTheme();
  const { height } = useWindowDimensions();
  const [tab, setTab] = useState<'requests' | 'invitations'>('requests');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function run(key: string, action: () => Promise<void>) {
    if (busy) return;
    setBusy(key);
    setError('');
    try {
      await action();
    } catch (cause) {
      setError(describeSyncError(cause, 'That action could not be completed.'));
    } finally {
      setBusy(null);
    }
  }

  const heading = { fontSize: 15, fontWeight: '700', paddingTop: 8 } as const;
  const note = { color: tokens.foregroundMuted, fontSize: 13, paddingVertical: 8 } as const;
  const row = {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderColor: tokens.borderSubtle,
  } as const;
  const identity = { flexGrow: 1, flexBasis: 150, minWidth: 0 } as const;
  const loading = tab === 'requests' ? requestsLoading : invitationsLoading;
  const loadError = tab === 'requests' ? requestsError : invitationsError;

  function responseActions(
    id: string,
    subject: string,
    respond: (id: string, response: 'accept' | 'decline') => Promise<void>,
  ) {
    const accepting = busy === `${id}:accept`;
    const declining = busy === `${id}:decline`;
    return (
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'flex-end',
          gap: 4,
          marginLeft: 'auto',
        }}
      >
        <RequestAction
          label={declining ? 'Declining…' : 'Decline'}
          subject={subject}
          busy={declining}
          disabled={busy !== null}
          onPress={() => void run(`${id}:decline`, () => respond(id, 'decline'))}
        />
        <RequestAction
          label={accepting ? 'Accepting…' : 'Accept'}
          subject={subject}
          primary
          busy={accepting}
          disabled={busy !== null}
          onPress={() => void run(`${id}:accept`, () => respond(id, 'accept'))}
        />
      </View>
    );
  }

  return (
    <Sheet visible={visible} onClose={onClose} title="Requests & invitations">
      <View style={{ width: '100%', maxWidth: 640, alignSelf: 'center' }}>
        <View
          accessibilityRole="tablist"
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}
        >
          {(
            [
              ['requests', 'Requests', requests?.incoming.length],
              ['invitations', 'Invitations', invitations?.length],
            ] as const
          ).map(([value, label, count]) => {
            const selected = tab === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setTab(value)}
                style={({ pressed }) => ({
                  flexGrow: 1,
                  minWidth: 48,
                  minHeight: 48,
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingHorizontal: 10,
                  borderBottomWidth: 2,
                  borderColor: selected ? tokens.primary : tokens.borderSubtle,
                  backgroundColor: pressed ? tokens.surfaceRaised : 'transparent',
                })}
              >
                <Text
                  style={{
                    color: selected ? tokens.primary : tokens.foregroundMuted,
                    fontWeight: selected ? '700' : '600',
                    fontSize: 14,
                  }}
                >
                  {label}
                  {count ? ` (${count})` : ''}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <ScrollView
          key={tab}
          style={{ maxHeight: Math.min(480, height * 0.55) }}
          contentContainerStyle={{ paddingBottom: 4 }}
          keyboardShouldPersistTaps="handled"
        >
          {error ? (
            <Text accessibilityRole="alert" style={[note, { color: tokens.destructive }]}>
              {error}
            </Text>
          ) : null}
          {loading ? (
            <Text accessibilityLiveRegion="polite" style={note}>
              {tab === 'requests' ? 'Loading requests…' : 'Loading invitations…'}
            </Text>
          ) : loadError ? (
            <Text accessibilityRole="alert" style={[note, { color: tokens.destructive }]}>
              {loadError}
            </Text>
          ) : tab === 'requests' ? (
            <>
              <Text accessibilityRole="header" style={heading}>
                Incoming
              </Text>
              {requests?.incoming.length ? (
                requests.incoming.map((request) => (
                  <View key={request.requestId} style={row}>
                    <View style={identity}>
                      <SocialPersonRow
                        profile={request.user}
                        detail={new Date(request.createdAt).toLocaleDateString()}
                        compact
                      />
                    </View>
                    {responseActions(
                      request.requestId,
                      request.user.displayName,
                      onRespondToRequest,
                    )}
                  </View>
                ))
              ) : (
                <Text style={note}>No incoming requests.</Text>
              )}
              <Text accessibilityRole="header" style={heading}>
                Sent
              </Text>
              {requests?.outgoing.length ? (
                requests.outgoing.map((request) => {
                  const cancelling = busy === `${request.requestId}:cancel`;
                  return (
                    <View key={request.requestId} style={row}>
                      <View style={identity}>
                        <SocialPersonRow
                          profile={request.user}
                          detail={new Date(request.createdAt).toLocaleDateString()}
                          compact
                        />
                      </View>
                      <RequestAction
                        label={cancelling ? 'Cancelling…' : 'Cancel'}
                        subject={`request to ${request.user.displayName}`}
                        busy={cancelling}
                        disabled={busy !== null}
                        onPress={() =>
                          void run(`${request.requestId}:cancel`, () =>
                            onCancelRequest(request.requestId),
                          )
                        }
                      />
                    </View>
                  );
                })
              ) : (
                <Text style={note}>No sent requests.</Text>
              )}
            </>
          ) : invitations?.length ? (
            invitations.map((invitation) => (
              <View key={invitation.id} style={row}>
                <View style={[identity, { paddingVertical: 6, gap: 2 }]}>
                  <Text style={{ fontSize: 15, fontWeight: '700' }}>{invitation.groupName}</Text>
                  <Text style={{ color: tokens.foregroundMuted, fontSize: 13 }}>
                    Invited by {invitation.inviter.displayName}
                    {invitation.inviter.username
                      ? ` (@${invitation.inviter.username.replace(/^@+/, '')})`
                      : ''}
                  </Text>
                </View>
                {responseActions(
                  invitation.id,
                  `invitation to ${invitation.groupName}`,
                  onRespondToInvitation,
                )}
              </View>
            ))
          ) : (
            <Text style={note}>No pending group invitations.</Text>
          )}
        </ScrollView>
      </View>
    </Sheet>
  );
}
