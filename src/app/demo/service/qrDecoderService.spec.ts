import * as CryptoJS from 'crypto-js';
import { environment } from '../../../environments/environment';
import { QrDecoderService } from './qrDecoderService';

describe('QrDecoderService', () => {
    let service: QrDecoderService;

    beforeEach(() => {
        service = new QrDecoderService();
    });

    it('should decrypt an encrypted invitation QR payload generated with backend format', () => {
        const expected = {
            accreditation: 'VIP Expo',
            benefits: 'Acceso total y almuerzo',
            person: 'Ana Pérez'
        };
        const encrypted = CryptoJS.AES.encrypt(
            JSON.stringify(expected),
            environment.qrKey
        ).toString();

        const result = service.decodePayload(encrypted, 'camera');

        expect(result.status).toBe('valid');
        expect(result.invitation).toEqual(expected);
        expect(result.rawPayload).toBe(encrypted);
    });

    it('should detect vCard contact QRs', () => {
        const vcard = 'BEGIN:VCARD\nVERSION:3.0\nFN:Ana Pérez\nTEL:0999999999\nEND:VCARD';
        const result = service.decodePayload(vcard, 'image');

        expect(result.status).toBe('vcard');
        expect(result.vcard?.fullName).toBe('Ana Pérez');
        expect(result.vcard?.phone).toBe('0999999999');
    });

    it('should return invalid for non-encrypted or wrong-key payloads', () => {
        const wrongEncrypted = CryptoJS.AES.encrypt(
            JSON.stringify({ person: 'Test' }),
            'WrongKey'
        ).toString();

        const result = service.decodePayload(wrongEncrypted, 'manual');

        expect(result.status).toBe('invalid');
        expect(result.errorMessage).toBeTruthy();
    });
});
