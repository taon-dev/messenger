//#region imports
import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Translation } from '@taon-dev/i18n/src';
import { catchError, exhaustMap, of, switchMap, timer } from 'rxjs';
import { Taon } from 'taon/src';

import { TaonAttachmentPreviewDialogComponent } from './taon-attachment-preview.component';
import type { TaonDirectConversationEntity } from './taon-direct-conversation.entity';
import type { TaonDirectMessageEntity } from './taon-direct-message.entity';
import { TaonMessengerApiService } from './taon-messenger-api.service';
import { TaonUserProfileDialogComponent } from './taon-user-profile.component';
//#endregion

@Component({
  selector: 'taon-direct-messages',
  standalone: true,
  imports: [
    DatePipe,
    DecimalPipe,
    MatCardModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    MatDialogModule,
    MatSnackBarModule,
    FormsModule,
  ],
  templateUrl: './taon-direct-messages.component.html',
  styleUrl: './taon-direct-messages.component.scss',
  providers: [TaonMessengerApiService],
})
export class TaonDirectMessagesComponent implements OnInit {
  private readonly translation = Translation.for(
    Taon.__FILE_RELATIVE_PATH,
    Taon.LANG_IMPORT_MAP,
  );

  readonly t = this.translation.for(this);

  private readonly api = inject(TaonMessengerApiService);

  readonly messages = signal<TaonDirectMessageEntity[]>([]);

  conversation?: TaonDirectConversationEntity;

  draft = '';

  readonly pendingAttachments = signal<any[]>([]);

  readonly sending = signal(false);

  private readonly destroyRef = inject(DestroyRef);

  private readonly dialog = inject(MatDialog);

  private readonly snackBar = inject(MatSnackBar);

  async openAttachment(attachment: any) {
    try {
      const url = await this.api.attachmentDownloadUrl(attachment.storageKey);
      this.dialog.open(TaonAttachmentPreviewDialogComponent, {
        width: 'min(920px, 94vw)',
        data: {
          fileName: attachment.fileName,
          mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes,
          downloadUrl: url,
          previewUrl: url,
        },
      });
    } catch (error) {
      console.error(error);
      this.snackBar.open(
        this.t.gettext('Unable to open attachment.'),
        this.t.gettext('Close'),
        {
          duration: 3000,
        },
      );
    }
  }

  async openUserProfile(message: any) {
    if (!this.conversation) return;
    try {
      const profile = await this.api.userProfile(
        message.senderId,
        this.conversation.id,
      );
      this.dialog.open(TaonUserProfileDialogComponent, {
        width: '520px',
        data: profile,
      });
    } catch (error) {
      console.error(error);
      this.snackBar.open(
        this.t.gettext('Unable to load user profile.'),
        this.t.gettext('Close'),
        {
          duration: 3000,
        },
      );
    }
  }

  ngOnInit() {
    this.api
      .conversation$()
      .pipe(
        switchMap(conversation => {
          this.conversation = conversation;
          void this.api.markRead(
            conversation.id,
            conversation.lastMessageCursor,
          );
          return timer(0, 5000).pipe(
            exhaustMap(() =>
              this.api
                .messages$(conversation.id, this.messages().at(-1)?.cursor || 0)
                .pipe(catchError(() => of([] as TaonDirectMessageEntity[]))),
            ),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(newer => {
        if (newer.length) {
          this.messages.update(items => [...items, ...newer]);
          const latest = newer.at(-1);
          if (this.conversation && latest)
            void this.api.markRead(this.conversation.id, latest.cursor);
        }
      });
  }

  onEnter(event: Event) {
    const keyboard = event as KeyboardEvent;
    if (!keyboard.shiftKey && !keyboard.isComposing) {
      keyboard.preventDefault();
      void this.send();
    }
  }

  async markUnread() {
    if (!this.conversation) return;
    await this.api.markUnread(this.conversation.id);
  }

  async selectAttachments(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    if (!this.conversation || !files.length) return;
    try {
      const uploaded = await this.api.uploadAttachments(
        this.conversation.id,
        files,
      );
      this.pendingAttachments.update(items => [...items, ...uploaded]);
    } catch (error) {
      console.error(error);
    } finally {
      input.value = '';
    }
  }

  async removePendingAttachment(attachment: any) {
    await this.api.removeAttachment(attachment.key);
    this.pendingAttachments.update(items =>
      items.filter(item => item.key !== attachment.key),
    );
  }

  async send() {
    const content = this.draft.trim();
    const keys = this.pendingAttachments().map(attachment => attachment.key);
    if ((!content && !keys.length) || !this.conversation || this.sending())
      return;
    this.sending.set(true);
    try {
      const sent = await this.api.send(this.conversation.id, content, keys);
      this.draft = '';
      this.pendingAttachments.set([]);
      this.messages.update(items => [...items, sent]);
    } catch (error) {
      console.error(error);
    } finally {
      this.sending.set(false);
    }
  }
}
