'use client';

import { PayPalScriptProvider } from '@paypal/react-paypal-js';
import { ToastProvider } from '@/components/ui/Toast';

const paypalClientId = process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID || '';

export default function Providers({ children }: { children: React.ReactNode }) {
    return (
        <PayPalScriptProvider
            options={{
                clientId: paypalClientId,
                currency: 'USD',
                intent: 'capture',
            }}
            deferLoading={!paypalClientId}
        >
            <ToastProvider>
                {children}
            </ToastProvider>
        </PayPalScriptProvider>
    );
}
