import { router } from 'expo-router';
import { PeopleHubScreen, type HubPerson } from '@finapp/ui/finance';
import { useHubData } from '@/hooks/useHubData';

const openPersonAnalytics = (person: HubPerson) =>
  router.push(`/network/person/${encodeURIComponent(person.id)}` as never);

/** People tab: the people you talk to and the groups you share (same as the web hub). */
export default function NetworkTab() {
  const { people, peopleTruncated, groups } = useHubData();
  return (
    <PeopleHubScreen
      people={people}
      peopleTruncated={peopleTruncated}
      groups={groups}
      onOpenAnalytics={() => router.push('/network/analytics' as never)}
      onOpenPeople={() => router.push('/(tabs)/people' as never)}
      onOpenGroups={() => router.push('/(tabs)/groups' as never)}
      onOpenPerson={(person) => {
        if (person.unreadCount && person.conversationId)
          router.push(`/messages/${encodeURIComponent(person.conversationId)}` as never);
        else if (person.username) router.push(`/@${encodeURIComponent(person.username)}` as never);
        else openPersonAnalytics(person);
      }}
      onOpenPersonAnalytics={openPersonAnalytics}
      onOpenGroup={(group) => router.push(`/group/${encodeURIComponent(group.id)}` as never)}
      onOpenGroupAnalytics={(group) =>
        router.push(`/group/${encodeURIComponent(group.id)}/analytics` as never)
      }
    />
  );
}
