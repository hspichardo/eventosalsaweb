import {
    Component,
    ElementRef,
    OnDestroy,
    OnInit,
    ViewChild
} from '@angular/core';
import jsQR from 'jsqr';
import { MessageService } from 'primeng/api';
import { BreadcrumbService } from '../../app.breadcrumb.service';
import { QrScanResult } from '../../demo/interfaces/invitationQr';
import { QrDecoderService } from '../../demo/service/qrDecoderService';

interface CameraOption {
    label: string;
    deviceId: string;
}

@Component({
    templateUrl: './qrScanner.component.html',
    styleUrls: ['./qrScanner.component.scss'],
    providers: [MessageService]
})
export class QrScannerComponent implements OnInit, OnDestroy {

    @ViewChild('videoElement') videoElement?: ElementRef<HTMLVideoElement>;
    @ViewChild('canvasElement') canvasElement?: ElementRef<HTMLCanvasElement>;

    cameraActive = false;
    scanning = false;
    cameraLoading = false;
    cameraError: string | null = null;

    availableCameras: CameraOption[] = [];
    selectedCameraId: string | null = null;

    manualPayload = '';
    currentResult: QrScanResult | null = null;
    scanHistory: QrScanResult[] = [];
    showTechnicalDetails = false;

    private mediaStream: MediaStream | null = null;
    private animationFrameId: number | null = null;
    private lastScanTimestamp = 0;
    private readonly scanIntervalMs = 90;

    constructor(
        private messageService: MessageService,
        private breadcrumbService: BreadcrumbService,
        private qrDecoderService: QrDecoderService
    ) {
        this.breadcrumbService.setItems([
            { label: 'Escáner QR' }
        ]);
    }

    ngOnInit(): void {
        this.loadCameraDevices();
    }

    ngOnDestroy(): void {
        this.stopCamera();
    }

    async loadCameraDevices(): Promise<void> {
        if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
            return;
        }
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const videoInputs = devices.filter(d => d.kind === 'videoinput');
            this.availableCameras = videoInputs.map((device, index) => ({
                label: device.label || `Cámara ${index + 1}`,
                deviceId: device.deviceId
            }));

            if (!this.selectedCameraId && this.availableCameras.length > 0) {
                const backCamera = this.availableCameras.find(cam =>
                    /back|rear|environment|trasera/i.test(cam.label)
                );
                this.selectedCameraId = backCamera
                    ? backCamera.deviceId
                    : this.availableCameras[0].deviceId;
            }
        } catch {
            // Permission not granted yet; labels will refresh after startCamera()
        }
    }

    async startCamera(): Promise<void> {
        this.cameraError = null;

        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            this.cameraError =
                'El navegador no permite acceso a la cámara en este contexto. Verifique usar HTTPS o localhost, o utilice la carga de imagen.';
            return;
        }

        this.stopStreamOnly();
        this.cameraLoading = true;

        try {
            const videoConstraints: MediaTrackConstraints = this.selectedCameraId
                ? { deviceId: { exact: this.selectedCameraId }, width: { ideal: 1280 }, height: { ideal: 720 } }
                : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } };

            this.mediaStream = await navigator.mediaDevices.getUserMedia({
                video: videoConstraints,
                audio: false
            });

            this.cameraActive = true;
            this.cameraLoading = false;

            await this.loadCameraDevices();

            const activeTrack = this.mediaStream.getVideoTracks()[0];
            const activeDeviceId = activeTrack?.getSettings?.().deviceId;
            if (activeDeviceId) {
                this.selectedCameraId = activeDeviceId;
            }

            setTimeout(() => this.attachStreamToVideo(), 0);
        } catch (err: any) {
            this.cameraLoading = false;
            this.cameraActive = false;
            this.scanning = false;
            this.cameraError = this.formatCameraError(err);
            this.messageService.add({
                severity: 'error',
                summary: 'Cámara no disponible',
                detail: this.cameraError,
                life: 4000
            });
        }
    }

    private attachStreamToVideo(): void {
        const video = this.videoElement?.nativeElement;
        if (!video || !this.mediaStream) {
            return;
        }

        video.srcObject = this.mediaStream;
        video.setAttribute('playsinline', 'true');
        video.muted = true;

        video.onloadedmetadata = () => {
            video.play()
                .then(() => {
                    this.scanning = true;
                    this.scheduleNextScan();
                })
                .catch(() => {
                    this.cameraError = 'No se pudo iniciar la reproducción de video de la cámara.';
                    this.stopCamera();
                });
        };
    }

    onCameraChange(): void {
        if (this.cameraActive) {
            this.startCamera();
        }
    }

    resumeScanning(): void {
        if (!this.mediaStream || !this.cameraActive) {
            this.startCamera();
            return;
        }
        const video = this.videoElement?.nativeElement;
        if (video) {
            video.play().catch(() => {});
        }
        this.scanning = true;
        this.scheduleNextScan();
    }

    pauseScanning(): void {
        this.scanning = false;
        if (this.animationFrameId !== null) {
            cancelAnimationFrame(this.animationFrameId);
            this.animationFrameId = null;
        }
        const video = this.videoElement?.nativeElement;
        if (video && !video.paused) {
            video.pause();
        }
    }

    stopCamera(): void {
        this.pauseScanning();
        this.stopStreamOnly();
        this.cameraActive = false;
    }

    private stopStreamOnly(): void {
        if (this.mediaStream) {
            this.mediaStream.getTracks().forEach(track => track.stop());
            this.mediaStream = null;
        }
        const video = this.videoElement?.nativeElement;
        if (video) {
            video.srcObject = null;
        }
    }

    private scheduleNextScan(): void {
        if (!this.scanning) {
            return;
        }
        this.animationFrameId = requestAnimationFrame((timestamp) => {
            this.scanVideoFrame(timestamp);
        });
    }

    private scanVideoFrame(timestamp: number): void {
        if (!this.scanning || !this.cameraActive) {
            return;
        }

        const video = this.videoElement?.nativeElement;
        const canvas = this.canvasElement?.nativeElement;

        if (
            video &&
            canvas &&
            video.readyState === video.HAVE_ENOUGH_DATA &&
            video.videoWidth > 0 &&
            video.videoHeight > 0 &&
            timestamp - this.lastScanTimestamp >= this.scanIntervalMs
        ) {
            this.lastScanTimestamp = timestamp;
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;

            const context = canvas.getContext('2d', { willReadFrequently: true });
            if (context) {
                context.drawImage(video, 0, 0, canvas.width, canvas.height);
                const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
                const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
                    inversionAttempts: 'attemptBoth'
                });

                if (decoded && decoded.data) {
                    this.pauseScanning();
                    this.handleDecodedQr(decoded.data, 'camera');
                    return;
                }
            }
        }

        this.scheduleNextScan();
    }

    onFileSelected(event: Event): void {
        const input = event.target as HTMLInputElement;
        const file = input.files?.[0];
        if (!file) {
            return;
        }

        const objectUrl = URL.createObjectURL(file);
        const image = new Image();

        image.onload = () => {
            try {
                const decodedText = this.decodeImageElement(image);
                if (decodedText) {
                    this.handleDecodedQr(decodedText, 'image');
                } else {
                    this.messageService.add({
                        severity: 'warn',
                        summary: 'Sin QR detectado',
                        detail: 'No se encontró ningún código QR legible en la imagen seleccionada.',
                        life: 3500
                    });
                }
            } finally {
                URL.revokeObjectURL(objectUrl);
                input.value = '';
            }
        };

        image.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            input.value = '';
            this.messageService.add({
                severity: 'error',
                summary: 'Error de imagen',
                detail: 'No se pudo cargar el archivo de imagen seleccionado.',
                life: 3500
            });
        };

        image.src = objectUrl;
    }

    private decodeImageElement(image: HTMLImageElement): string | null {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) {
            return null;
        }

        const attempts = [1, 0.5, 1.5];
        for (const scale of attempts) {
            const width = Math.max(1, Math.round(image.naturalWidth * scale));
            const height = Math.max(1, Math.round(image.naturalHeight * scale));
            if (width > 2400 || height > 2400) {
                continue;
            }

            canvas.width = width;
            canvas.height = height;
            context.clearRect(0, 0, width, height);
            context.drawImage(image, 0, 0, width, height);

            const imageData = context.getImageData(0, 0, width, height);
            const result = jsQR(imageData.data, width, height, {
                inversionAttempts: 'attemptBoth'
            });
            if (result?.data) {
                return result.data;
            }
        }

        return null;
    }

    decodeManualPayload(): void {
        if (!this.manualPayload || !this.manualPayload.trim()) {
            this.messageService.add({
                severity: 'warn',
                summary: 'Texto vacío',
                detail: 'Pegue o ingrese el texto cifrado del QR antes de descifrar.',
                life: 3000
            });
            return;
        }
        this.handleDecodedQr(this.manualPayload, 'manual');
    }

    handleDecodedQr(rawData: string, source: 'camera' | 'image' | 'manual'): void {
        const result = this.qrDecoderService.decodePayload(rawData, source);
        this.currentResult = result;
        this.manualPayload = result.rawPayload;
        this.scanHistory = [result, ...this.scanHistory].slice(0, 25);

        if (result.status === 'valid') {
            this.messageService.add({
                severity: 'success',
                summary: 'QR válido',
                detail: `Acreditación descifrada: ${result.invitation?.person || 'Sin nombre'}`,
                life: 3000
            });
        } else if (result.status === 'vcard') {
            this.messageService.add({
                severity: 'info',
                summary: 'QR de contacto detectado',
                detail: result.errorMessage,
                life: 4000
            });
        } else {
            this.messageService.add({
                severity: 'error',
                summary: 'QR inválido',
                detail: result.errorMessage || 'No se pudo descifrar el código QR.',
                life: 4000
            });
        }
    }

    selectHistoryItem(item: QrScanResult): void {
        this.currentResult = item;
        this.manualPayload = item.rawPayload;
    }

    clearResult(): void {
        this.currentResult = null;
        this.manualPayload = '';
    }

    clearHistory(): void {
        this.scanHistory = [];
    }

    async copyText(text: string | undefined, label: string): Promise<void> {
        if (!text) {
            return;
        }
        try {
            await navigator.clipboard.writeText(text);
            this.messageService.add({
                severity: 'info',
                summary: 'Copiado',
                detail: `${label} copiado al portapapeles.`,
                life: 2500
            });
        } catch {
            this.messageService.add({
                severity: 'error',
                summary: 'Error',
                detail: 'No se pudo copiar al portapapeles.',
                life: 2500
            });
        }
    }

    getSourceLabel(source: 'camera' | 'image' | 'manual'): string {
        switch (source) {
            case 'camera':
                return 'Cámara';
            case 'image':
                return 'Imagen';
            case 'manual':
                return 'Manual';
        }
    }

    private formatCameraError(error: any): string {
        const name = error?.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
            return 'Permiso de cámara denegado. Habilite el acceso a la cámara en el navegador.';
        }
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
            return 'No se detectó ninguna cámara conectada en este dispositivo.';
        }
        if (name === 'NotReadableError' || name === 'TrackStartError') {
            return 'La cámara está siendo utilizada por otra aplicación.';
        }
        return 'No se pudo acceder a la cámara. Puede subir una imagen del QR o pegar el texto cifrado.';
    }
}
