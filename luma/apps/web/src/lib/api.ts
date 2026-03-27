const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.luma.om';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  // Destructure headers out so the spread doesn't overwrite our constructed Headers
  const { headers: _ignored, ...rest } = options;

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      credentials: 'include',
      ...rest,
      headers,
    });
  } catch {
    throw new Error('Failed to reach the server. Please check your connection and try again.');
  }

  if (res.status === 401) {
    // Not authenticated — redirect to login
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.href = '/login';
    }
    throw new Error('Not authenticated');
  }

  if (res.status === 429) {
    const retryAfter = res.headers.get('retry-after');
    const seconds = retryAfter && !isNaN(Number(retryAfter)) ? Number(retryAfter) : 10;
    throw new Error(`Too many requests. Please wait ${seconds} seconds and try again.`);
  }

  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

// ── Auth ──

export interface User {
  id: string;
  email: string;
  name: string;
  avatar_url: string;
  credits: number;
  is_admin: boolean;
  is_subscribed: boolean;
  subdomain: string | null;
}

export const auth = {
  me: () => request<User>('/api/auth/me'),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  deletePermanent: () => request<{ ok: boolean }>('/api/auth/delete-permanent', { method: 'POST' }),
  loginUrl: () => `${API_URL}/api/auth/google`,
};

// ── Chat ──

export interface ChatResponse {
  content: string;
  credits: number;
}

export interface ChatStreamResponse {
  content: string;
  credits: number;
}

export interface ChatStatus {
  provisioned: boolean;
  ready: boolean;
  phase?: string;
  status?: string;
  since?: string;
}

export interface ProvisionResponse {
  ready: boolean;
  phase?: string;
  retryAfter?: number;
  jobId?: string;
}

export interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface CommandResponse {
  ok: boolean;
  output?: string;
  error?: string;
}

export interface PendingResponse {
  pending: boolean;
  id?: string;
  status?: 'streaming' | 'completed' | 'failed';
  userMessage?: string;
  content?: string;
  tokensUsed?: number;
  credits?: number;
  error?: string;
}

function extractSseEvents(buffer: string): { events: string[]; remaining: string } {
  const events: string[] = [];
  let remaining = buffer;

  while (true) {
    const separatorIndex = remaining.indexOf('\n\n');
    if (separatorIndex === -1) break;

    const rawEvent = remaining.slice(0, separatorIndex);
    remaining = remaining.slice(separatorIndex + 2);

    const dataLines = rawEvent
      .split('\n')
      .map(line => line.replace(/\r$/, ''))
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).replace(/^\s/, ''));

    if (dataLines.length > 0) {
      events.push(dataLines.join('\n'));
    }
  }

  return { events, remaining };
}

export const chat = {
  send: (messages: Message[]) =>
    request<ChatResponse>('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ messages }),
    }),
  sendStream: async (
    messages: Message[],
    onDelta: (delta: string) => void
  ): Promise<ChatStreamResponse> => {
    let res: Response;
    try {
      res = await fetch(`${API_URL}/api/chat/stream`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ messages }),
      });
    } catch {
      throw new Error('Failed to reach the server. Please check your connection and try again.');
    }

    if (res.status === 401) {
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
      throw new Error('Not authenticated');
    }

    if (res.status === 429) {
      const retryAfter = res.headers.get('retry-after');
      const seconds = retryAfter && !isNaN(Number(retryAfter)) ? Number(retryAfter) : 10;
      throw new Error(`Too many requests. Please wait ${seconds} seconds and try again.`);
    }

    if (!res.ok) {
      let errorMessage = `Request failed (${res.status})`;
      try {
        const data = await res.json();
        errorMessage = data.error || errorMessage;
      } catch {
        // ignore parse errors
      }
      throw new Error(errorMessage);
    }

    if (!res.body) {
      throw new Error('Streaming response body is missing');
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullContent = '';
    let credits = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;

      buffer += decoder.decode(value, { stream: true });
      const parsed = extractSseEvents(buffer);
      buffer = parsed.remaining;

      for (const eventData of parsed.events) {
        if (eventData === '[DONE]') {
          return { content: fullContent, credits };
        }

        let payload: { type?: string; delta?: string; content?: string; credits?: number; error?: string };
        try {
          payload = JSON.parse(eventData);
        } catch {
          continue;
        }

        if (payload.type === 'chunk' && typeof payload.delta === 'string' && payload.delta.length > 0) {
          fullContent += payload.delta;
          onDelta(payload.delta);
          continue;
        }

        if (payload.type === 'done') {
          if (typeof payload.content === 'string' && payload.content.length > fullContent.length) {
            const tail = payload.content.slice(fullContent.length);
            if (tail.length > 0) {
              fullContent = payload.content;
              onDelta(tail);
            }
          }

          if (typeof payload.credits === 'number') {
            credits = payload.credits;
          }

          continue;
        }

        if (payload.type === 'error') {
          throw new Error(payload.error || 'AI service temporarily unavailable. Please try again.');
        }
      }
    }

    return { content: fullContent, credits };
  },
  status: () => request<ChatStatus>('/api/chat/status'),
  provision: () => request<ProvisionResponse>('/api/chat/provision', { method: 'POST' }),
  getPending: () => request<PendingResponse>('/api/chat/pending'),
  ackPending: (id: string) => request<{ ok: boolean }>('/api/chat/pending/ack', {
    method: 'POST',
    body: JSON.stringify({ id }),
  }),
  command: (command: string, args?: string) =>
    request<CommandResponse>('/api/chat/command', {
      method: 'POST',
      body: JSON.stringify({ command, args }),
    }),
};

// ── Settings (admin) ──

export interface Provider {
  id: string;
  name: string;
  configured: boolean;
}

export interface ProvidersResponse {
  order: string[];
  providers: Provider[];
}

export const settings = {
  getProviders: () => request<ProvidersResponse>('/api/settings/providers'),
  updateProviders: (order: string[]) =>
    request<{ order: string[] }>('/api/settings/providers', {
      method: 'PUT',
      body: JSON.stringify({ order }),
    }),
};

// ── Credits ──

export interface CreditBalance {
  credits: number;
}

export const credits = {
  balance: () => request<CreditBalance>('/api/credits/balance'),
};

// ── Site (subdomain hosting) ──

export interface SubdomainResponse {
  subdomain: string | null;
}

export const site = {
  getSubdomain: () => request<SubdomainResponse>('/api/site/subdomain'),
  setSubdomain: (subdomain: string) =>
    request<SubdomainResponse>('/api/site/subdomain', {
      method: 'PUT',
      body: JSON.stringify({ subdomain }),
    }),
  releaseSubdomain: () =>
    request<SubdomainResponse>('/api/site/subdomain', { method: 'DELETE' }),
};

// ── Skills ──

export interface Skill {
  id: string;
  name: string;
  description: string;
  category: string;
  downloads?: number;
  note?: string;
  icon: string;
  installed: boolean;
  builtIn?: boolean;
}

export interface SkillsCatalogResponse {
  catalog: Skill[];
  containerReady: boolean;
}

export interface SkillActionResponse {
  ok: boolean;
  skill: string;
  output?: string;
}

export interface CommunitySkill {
  id: string;
  skillId: string;
  name: string;
  description: string;
  installCount: number;
  createdAt: string;
  updatedAt: string;
  creator: { name: string; avatar: string | null };
  installed: boolean;
}

export interface CommunitySkillsResponse {
  skills: CommunitySkill[];
  containerReady: boolean;
}

export interface MySkill {
  id: string;
  skill_id: string;
  name: string;
  description: string;
  content: string;
  is_published: boolean;
  install_count: number;
  created_at: string;
  updated_at: string;
}

export interface CreateSkillPayload {
  skillId: string;
  name: string;
  description: string;
  content: string;
  publish?: boolean;
}

export const skills = {
  getCatalog: () => request<SkillsCatalogResponse>('/api/skills/catalog'),
  install: (skill: string) =>
    request<SkillActionResponse>('/api/skills/install', {
      method: 'POST',
      body: JSON.stringify({ skill }),
    }),
  uninstall: (skill: string) =>
    request<SkillActionResponse>('/api/skills/uninstall', {
      method: 'POST',
      body: JSON.stringify({ skill }),
    }),
  getCommunity: () => request<CommunitySkillsResponse>('/api/skills/community'),
  getMySkills: () => request<{ skills: MySkill[] }>('/api/skills/my-skills'),
  create: (payload: CreateSkillPayload) =>
    request<{ ok: boolean; skill: { id: string; skill_id: string; name: string; is_published: boolean } }>('/api/skills/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  update: (id: string, payload: Partial<{ name: string; description: string; content: string; is_published: boolean }>) =>
    request<{ ok: boolean; skill: MySkill }>(`/api/skills/community/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteCommunity: (id: string) =>
    request<{ ok: boolean }>(`/api/skills/community/${id}`, { method: 'DELETE' }),
  installCommunity: (id: string) =>
    request<{ ok: boolean; skill: string }>('/api/skills/install-community', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),
};
