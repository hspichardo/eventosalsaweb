import { Injectable } from '@angular/core';
import * as CryptoJS from 'crypto-js';
import { environment } from '../../../environments/environment';
import {
    InvitationQrPayload,
    QrScanResult,
    VCardContactPayload
} from '../interfaces/invitationQr';

@Injectable({
    providedIn: 'root'
})
export class QrDecoderService {

    decodePayload(rawPayload: string, source: 'camera' | 'image' | 'manual'): QrScanResult {
        const trimmed = (rawPayload || '').trim();
        const scannedAt = new Date();

        if (!trimmed) {
            return {
                status: 'invalid',
                scannedAt,
                rawPayload: trimmed,
                source,
                errorMessage: 'El código QR no contiene texto legible.'
            };
        }

        if (trimmed.toUpperCase().startsWith('BEGIN:VCARD')) {
            return {
                status: 'vcard',
                scannedAt,
                rawPayload: trimmed,
                source,
                vcard: this.parseVCard(trimmed),
                errorMessage: 'Este QR corresponde a una tarjeta de contacto (vCard), no al QR cifrado de acreditación.'
            };
        }

        try {
            const bytes = CryptoJS.AES.decrypt(trimmed, environment.qrKey);
            const decryptedText = bytes.toString(CryptoJS.enc.Utf8);

            if (!decryptedText) {
                return {
                    status: 'invalid',
                    scannedAt,
                    rawPayload: trimmed,
                    source,
                    errorMessage: 'No se pudo descifrar el contenido del QR con la clave configurada.'
                };
            }

            const parsed = JSON.parse(decryptedText);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                return {
                    status: 'invalid',
                    scannedAt,
                    rawPayload: trimmed,
                    decryptedJson: decryptedText,
                    source,
                    errorMessage: 'El contenido descifrado no tiene un formato JSON de acreditación válido.'
                };
            }

            const hasInvitationFields =
                'person' in parsed || 'accreditation' in parsed || 'benefits' in parsed;

            if (!hasInvitationFields) {
                return {
                    status: 'invalid',
                    scannedAt,
                    rawPayload: trimmed,
                    decryptedJson: JSON.stringify(parsed, null, 2),
                    source,
                    errorMessage: 'El JSON descifrado no contiene los campos esperados (person, accreditation, benefits).'
                };
            }

            const invitation: InvitationQrPayload = {
                person: parsed.person != null ? String(parsed.person) : '',
                accreditation: parsed.accreditation != null ? String(parsed.accreditation) : '',
                benefits: parsed.benefits != null ? String(parsed.benefits) : ''
            };

            return {
                status: 'valid',
                scannedAt,
                rawPayload: trimmed,
                decryptedJson: JSON.stringify(parsed, null, 2),
                invitation,
                source
            };
        } catch (error) {
            return {
                status: 'invalid',
                scannedAt,
                rawPayload: trimmed,
                source,
                errorMessage: 'Código QR inválido o no cifrado por el sistema.'
            };
        }
    }

    private parseVCard(rawVCard: string): VCardContactPayload {
        const lines = rawVCard.split(/\r?\n/);
        const vcard: VCardContactPayload = {};

        for (const line of lines) {
            const upperLine = line.toUpperCase();
            if (upperLine.startsWith('FN:')) {
                vcard.fullName = line.substring(3).trim();
            } else if (upperLine.startsWith('TEL')) {
                const colonIdx = line.indexOf(':');
                if (colonIdx !== -1) {
                    vcard.phone = line.substring(colonIdx + 1).trim();
                }
            } else if (upperLine.startsWith('EMAIL')) {
                const colonIdx = line.indexOf(':');
                if (colonIdx !== -1) {
                    vcard.email = line.substring(colonIdx + 1).trim();
                }
            } else if (upperLine.startsWith('ORG:')) {
                vcard.organization = line.substring(4).trim();
            }
        }

        return vcard;
    }
}
