//#region imports
import { DecimalPipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Translation } from '@taon-dev/i18n/src';
import { Taon } from 'taon/src';
//#endregion

export interface TaonAttachmentPreviewData {
  fileName: string;
  fileType?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
  authorName?: string | null;
  downloadUrl: string;
  previewUrl?: string | null;
}

@Component({
  selector: 'taon-attachment-preview',
  standalone: true,
  imports: [
    DecimalPipe,
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
  ],
  templateUrl: './taon-attachment-preview.component.html',
  styleUrl: './taon-attachment-preview.component.scss',
})
export class TaonAttachmentPreviewDialogComponent implements OnInit {
  private readonly translation = Translation.for(
    Taon.__FILE_RELATIVE_PATH,
    Taon.LANG_IMPORT_MAP,
  );

  readonly t = this.translation.for(this);

  readonly data = inject<TaonAttachmentPreviewData>(MAT_DIALOG_DATA);

  readonly dialogRef = inject(
    MatDialogRef<TaonAttachmentPreviewDialogComponent>,
  );

  private readonly sanitizer = inject(DomSanitizer);

  readonly loading = signal(false);

  readonly error = signal<string | null>(null);

  readonly textContent = signal('');

  zoom = 100;

  ngOnInit() {
    if (this.previewKind === 'text') void this.loadText();
  }

  get previewKind():
    | 'image'
    | 'video'
    | 'audio'
    | 'pdf'
    | 'text'
    | 'unsupported' {
    const mime = (this.data.mimeType || '').toLowerCase();
    if (mime.startsWith('image/') && !mime.includes('svg')) return 'image';
    if (mime.startsWith('video/')) return 'video';
    if (mime.startsWith('audio/')) return 'audio';
    if (mime === 'application/pdf') return 'pdf';
    if (
      mime.startsWith('text/') ||
      /\.(txt|csv|log|json)$/i.test(this.data.fileName)
    )
      return 'text';
    return 'unsupported';
  }

  get previewResourceUrl(): SafeResourceUrl {
    const url = this.data.previewUrl || this.data.downloadUrl;
    const parsedUrl = new URL(url, window.location.origin);
    if (
      !this.isTrustedPreviewUrl(parsedUrl) ||
      !/\/Taon(?:DirectMessage|ClientProject)AttachmentController\/download$/.test(
        parsedUrl.pathname,
      )
    ) {
      throw new Error(
        this.t.gettext('Attachment preview URL is not authorized.'),
      );
    }
    return this.sanitizer.bypassSecurityTrustResourceUrl(parsedUrl.toString());
  }

  /**
   * Download URLs are built by the backend controller: in production they
   * share the frontend origin, in dev the backend runs on another port
   * of the same host.
   */
  private isTrustedPreviewUrl(url: URL): boolean {
    return (
      url.origin === window.location.origin ||
      (url.protocol === window.location.protocol &&
        url.hostname === window.location.hostname)
    );
  }

  private async loadText() {
    this.loading.set(true);
    this.error.set(null);
    try {
      const url = new URL(
        this.data.previewUrl || this.data.downloadUrl,
        window.location.origin,
      );
      if (!this.isTrustedPreviewUrl(url))
        throw new Error(
          this.t.gettext('Text preview must use the current origin.'),
        );
      const response = await fetch(url, { credentials: 'same-origin' });
      if (!response.ok)
        throw new Error(
          this.t.gettext('Text preview failed with status [[ status ]]', {
            status: response.status,
          }),
        );
      this.textContent.set(await response.text());
    } catch (error) {
      this.error.set(
        error instanceof Error
          ? error.message
          : this.t.gettext('Unable to preview this file.'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  zoomIn() {
    this.zoom = Math.min(200, this.zoom + 25);
  }

  zoomOut() {
    this.zoom = Math.max(50, this.zoom - 25);
  }

  close() {
    this.dialogRef.close();
  }
}
