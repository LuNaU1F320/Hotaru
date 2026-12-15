import { useCallback, useEffect, useState } from 'react';
import { useMilestoneStore } from '../../store/useMilestoneStore';
import { LOCAL_SERVER_ID, resolveServer } from '../../services/serverBookmarks';
import { getStoredSyncToken } from '../../crdt/provider';
import { fetchDiscordConfig, type DiscordServerConfig, type DiscordTarget } from '../../services/discordNotify';

/** Discord settings of the open project, read from the server that holds it. */
export function useDiscordConfig() {
  const { currentProject, serverBookmarks, integrationSettings } = useMilestoneStore();
  const [config, setConfig] = useState<DiscordServerConfig | null>(null);
  const [error, setError] = useState<string | null>(null);

  const link = currentProject?.sync;
  const localToken = integrationSettings.syncNetwork?.apiToken || getStoredSyncToken();
  const server = link ? resolveServer(link.serverId, serverBookmarks, localToken) : null;
  const target: DiscordTarget | null =
    link && server ? { serverUrl: server.url, token: server.token, room: link.room } : null;
  const targetKey = target ? `${target.serverUrl}|${target.token}|${target.room}` : '';

  const reload = useCallback(async () => {
    if (!target) {
      setConfig(null);
      return;
    }
    try {
      setConfig(await fetchDiscordConfig(target));
      setError(null);
    } catch (err: any) {
      setConfig(null);
      setError(err?.message || '서버에서 디스코드 설정을 읽지 못했습니다.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Single API_TOKEN model: editing is available on both the bundled server and Cloudflare servers that support /api/discord/config.
  const canEdit = Boolean(target && (link?.serverId === LOCAL_SERVER_ID || config !== null));
  return { config, error, target, isHost: canEdit, reload, setConfig };
}
