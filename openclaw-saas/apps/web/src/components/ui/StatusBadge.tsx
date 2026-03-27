'use client';

const statusConfig: Record<string, { bg: string; text: string; dot: string; label: string }> = {
    running: { bg: 'bg-emerald-100', text: 'text-emerald-700', dot: 'bg-emerald-500', label: 'Running' },
    pending: { bg: 'bg-amber-100', text: 'text-amber-700', dot: 'bg-amber-500', label: 'Pending' },
    provisioning: { bg: 'bg-blue-100', text: 'text-blue-700', dot: 'bg-blue-500', label: 'Provisioning' },
    frozen: { bg: 'bg-sky-100', text: 'text-sky-700', dot: 'bg-sky-400', label: 'Stopped' },
    stopped: { bg: 'bg-gray-100', text: 'text-gray-600', dot: 'bg-gray-400', label: 'Stopped' },
    error: { bg: 'bg-red-100', text: 'text-red-700', dot: 'bg-red-500', label: 'Error' },
    deleting: { bg: 'bg-orange-100', text: 'text-orange-700', dot: 'bg-orange-500', label: 'Deleting' },
    deleted: { bg: 'bg-gray-100', text: 'text-gray-400', dot: 'bg-gray-300', label: 'Deleted' },
};

export default function StatusBadge({ status }: { status: string }) {
    const config = statusConfig[status] || { bg: 'bg-gray-100', text: 'text-gray-600', dot: 'bg-gray-400', label: status };

    return (
        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${config.bg} ${config.text}`}>
            <span className={`w-2 h-2 rounded-full ${config.dot} ${status === 'running' ? 'animate-pulse' : ''}`} />
            {config.label}
        </span>
    );
}
