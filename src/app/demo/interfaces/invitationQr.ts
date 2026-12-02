export interface InvitationQrPayload {
    accreditation: string;
    benefits: string;
    person: string;
}

export interface VCardContactPayload {
    fullName?: string;
    phone?: string;
    email?: string;
    organization?: string;
}

export interface QrScanResult {
    status: 'valid' | 'vcard' | 'invalid';
    scannedAt: Date;
    rawPayload: string;
    decryptedJson?: string;
    invitation?: InvitationQrPayload;
    vcard?: VCardContactPayload;
    errorMessage?: string;
    source: 'camera' | 'image' | 'manual';
}
