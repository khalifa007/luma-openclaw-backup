'use client';

import { createContext, useContext, useState, useCallback, ReactNode } from 'react';

interface Toast {
    id: number;
    message: string;
    type: 'success' | 'error' | 'info';
}

interface ToastContextType {
    toast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const ToastContext = createContext<ToastContextType>({ toast: () => { } });

export function useToast() {
    return useContext(ToastContext);
}

let toastId = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
    const [toasts, setToasts] = useState<Toast[]>([]);

    const toast = useCallback((message: string, type: 'success' | 'error' | 'info' = 'success') => {
        const id = ++toastId;
        setToasts(prev => [...prev, { id, message, type }]);
        setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 4000);
    }, []);

    const icons = { success: '✅', error: '❌', info: 'ℹ️' };
    const colors: Record<string, string> = {
        success: 'bg-emerald-50 border-emerald-300',
        error: 'bg-red-50 border-red-300',
        info: 'bg-blue-50 border-blue-300',
    };

    return (
        <ToastContext.Provider value={{ toast }}>
            {children}
            <div className="fixed bottom-6 right-6 z-[100] space-y-2">
                {toasts.map((t) => (
                    <div
                        key={t.id}
                        className={`flex items-center gap-2 px-5 py-3 rounded-xl border-2 shadow-lg ${colors[t.type]}`}
                        style={{
                            borderStyle: 'solid',
                            animation: 'sketch-wobble 0.3s ease-out',
                        }}
                    >
                        <span>{icons[t.type]}</span>
                        <span className="text-sm font-medium">{t.message}</span>
                    </div>
                ))}
            </div>
        </ToastContext.Provider>
    );
}
