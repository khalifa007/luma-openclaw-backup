const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'https://api.luma.om';

interface ApiOptions extends RequestInit {
    skipAuth?: boolean;
}

class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
        super(message);
        this.status = status;
    }
}

async function request<T>(path: string, options: ApiOptions = {}): Promise<T> {
    const { skipAuth, ...fetchOptions } = options;

    // Only set Content-Type header if there's a body
    const headers: Record<string, string> = {
        ...fetchOptions.headers as Record<string, string>,
    };

    if (fetchOptions.body) {
        headers['Content-Type'] = 'application/json';
    }

    const res = await fetch(`${API_BASE}${path}`, {
        credentials: 'include',
        headers,
        ...fetchOptions,
    });

    if (!res.ok) {
        const data = await res.json().catch(() => ({ error: res.statusText }));
        throw new ApiError(data.error || 'Something went wrong', res.status);
    }

    return res.json();
}

// Auth
export const auth = {
    me: () => request<{ user: any }>('/api/auth/me'),
    logout: () => request<{ success: boolean }>('/api/auth/logout', { method: 'POST' }),
    googleUrl: () => `${API_BASE}/api/auth/google`,
};

// Instances
export const instances = {
    list: () => request<{ instances: any[] }>('/api/instances'),
    get: (id: string) => request<{ instance: any }>(`/api/instances/${id}`),
    create: (data: { name: string; imageType?: string; telegramBotToken?: string; telegramUserId?: string; apiKey?: string; provider?: string; model?: string }) =>
        request<{ success: boolean; instance: any }>('/api/instances', { method: 'POST', body: JSON.stringify(data) }),
    delete: (id: string) => request<{ success: boolean }>(`/api/instances/${id}`, { method: 'DELETE' }),
    stop: (id: string) => request<{ success: boolean }>(`/api/instances/${id}/stop`, { method: 'POST' }),
    start: (id: string) => request<{ success: boolean }>(`/api/instances/${id}/start`, { method: 'POST' }),
    restart: (id: string) => request<{ success: boolean }>(`/api/instances/${id}/restart`, { method: 'POST' }),
    retry: (id: string) => request<{ success: boolean }>(`/api/instances/${id}/retry`, { method: 'POST' }),
    podStatus: (id: string) => request<{ podStatus: string }>(`/api/instances/${id}/pod-status`),
    jobs: (id: string) => request<{ jobs: any[] }>(`/api/instances/${id}/jobs`),
    updateName: (id: string, name: string) =>
        request<{ success: boolean }>(`/api/instances/${id}/name`, { method: 'PATCH', body: JSON.stringify({ name }) }),
    updateTelegramToken: (id: string, telegramBotToken: string) =>
        request<{ success: boolean }>(`/api/instances/${id}/telegram-token`, { method: 'PATCH', body: JSON.stringify({ telegramBotToken }) }),
    updateApiKey: (id: string, provider: string, apiKey: string) =>
        request<{ success: boolean }>(`/api/instances/${id}/api-key`, { method: 'PATCH', body: JSON.stringify({ provider, apiKey }) }),
    getConfig: (id: string) => request<{ config: any }>(`/api/instances/${id}/config`),
    updateConfig: (id: string, config: any) =>
        request<{ success: boolean }>(`/api/instances/${id}/config`, { method: 'PATCH', body: JSON.stringify(config) }),
    approvePairing: (id: string, pairingCode: string) =>
        request<{ success: boolean; message: string }>(`/api/instances/${id}/approve-pairing`, { method: 'POST', body: JSON.stringify({ pairingCode }) }),
};

// Images
export const images = {
    list: () => request<{ images: any[] }>('/api/images'),
};

// Payments
export const payments = {
    createOrder: (amount: number) =>
        request<{ orderId: string }>('/api/payments/create-order', { method: 'POST', body: JSON.stringify({ amount }) }),
    captureOrder: (orderId: string) =>
        request<{ success: boolean; newBalance: number; alreadyCaptured?: boolean }>('/api/payments/capture-order', { method: 'POST', body: JSON.stringify({ orderId }) }),
};

// Credits
export const credits = {
    balance: () => request<{ credits: number; costPerHour: number; estimatedHoursRemaining: number; runningInstances: number }>('/api/credits'),
    transactions: (limit = 20, offset = 0) =>
        request<{ transactions: any[] }>(`/api/credits/transactions?limit=${limit}&offset=${offset}`),
};

export { ApiError };
