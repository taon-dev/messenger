//#region imports
import { DatePipe } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Translation } from '@taon-dev/i18n/src';
import { catchError, EMPTY, of, Subject, switchMap, timer } from 'rxjs';
import { Taon } from 'taon/src';

import { TaonAttachmentPreviewDialogComponent } from './taon-attachment-preview.component';
import type { TaonDirectConversationEntity } from './taon-direct-conversation.entity';
import type { TaonDirectMessageEntity } from './taon-direct-message.entity';
import { TaonMessengerApiService } from './taon-messenger-api.service';
import { TaonUserProfileDialogComponent } from './taon-user-profile.component';
//#endregion

type TaonConversationSummary = TaonDirectConversationEntity & {
  clientName?: string | null;
  clientUsername?: string | null;
  lastMessagePreview?: string | null;
  unread?: boolean;
};

@Component({
  selector: 'taon-messenger-backoffice',
  standalone: true,
  imports: [
    DatePipe,
    MatCardModule,
    MatListModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatIconModule,
    MatTooltipModule,
    MatProgressSpinnerModule,
    MatDialogModule,
    MatSnackBarModule,
    FormsModule,
  ],
  templateUrl: './taon-messenger-backoffice.component.html',
  styleUrl: './taon-messenger-backoffice.component.scss',
  providers: [TaonMessengerApiService],
})
export class TaonMessengerBackofficeComponent implements OnInit {
  private readonly translation = Translation.for(
    Taon.__FILE_RELATIVE_PATH,
    Taon.LANG_IMPORT_MAP,
  );

  readonly t = this.translation.for(this);

  private readonly api = inject(TaonMessengerApiService);

  readonly conversations = signal<TaonConversationSummary[]>([]);

  readonly selected = signal<TaonDirectConversationEntity | null>(null);

  readonly messages = signal<TaonDirectMessageEntity[]>([]);

  draft = '';

  readonly pendingAttachments = signal<any[]>([]);

  readonly sending = signal(false);

  readonly loading = signal(true);

  search = '';

  showConversation = false;

  private readonly destroyRef = inject(DestroyRef);

  private readonly dialog = inject(MatDialog);

  private readonly snackBar = inject(MatSnackBar);

  private readonly selectedConversation$ =
    new Subject<TaonConversationSummary | null>();

  ngOnInit() {
    this.api
      .conversations$()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(items => {
        this.conversations.set(items);
        this.loading.set(false);
      });
    this.selectedConversation$
      .pipe(
        switchMap(conversation =>
          conversation
            ? timer(5000, 5000).pipe(
                switchMap(() =>
                  this.api
                    .messages$(
                      conversation.id,
                      this.messages().at(-1)?.cursor || 0,
                    )
                    .pipe(
                      catchError(() => of([] as TaonDirectMessageEntity[])),
                    ),
                ),
              )
            : EMPTY,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(newer => {
        if (newer.length) {
          this.messages.update(items => [...items, ...newer]);
          const conversation = this.selected();
          const latest = newer.at(-1);
          if (conversation && latest)
            void this.api.markRead(conversation.id, latest.cursor);
        }
      });
  }

  async open(conversation: TaonConversationSummary) {
    this.selected.set(conversation);
    this.selectedConversation$.next(conversation);
    this.showConversation = true;
    this.loading.set(true);
    this.messages.set([]);
    this.pendingAttachments.set([]);
    try {
      await this.refresh();
      const readCursor = this.messages().at(-1)?.cursor || 0;
      await this.api.markRead(conversation.id, readCursor);
    } finally {
      this.loading.set(false);
    }
  }

  filteredConversations(): TaonDirectConversationEntity[] {
    const query = this.search.trim().toLowerCase();
    if (!query) return this.conversations();
    return this.conversations().filter(conversation =>
      String(conversation.clientId).includes(query),
    );
  }

  closeConversation() {
    this.showConversation = false;
    this.selected.set(null);
    this.selectedConversation$.next(null);
  }

  clientName(conversation: TaonConversationSummary): string {
    return (
      conversation.clientName ||
      this.t.gettext('Client [[ clientId ]]', {
        clientId: conversation.clientId,
      })
    );
  }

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
    const conversation = this.selected();
    if (!conversation) return;
    try {
      const profile = await this.api.userProfile(
        message.senderId,
        conversation.id,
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

  async refresh() {
    const conversation = this.selected();
    if (!conversation) return;
    const cursor = this.messages().at(-1)?.cursor || 0;
    const newer = await this.api.messages(conversation.id, cursor);
    if (newer.length) this.messages.update(items => [...items, ...newer]);
  }

  async markUnread(conversation: TaonDirectConversationEntity) {
    await this.api.markUnread(conversation.id);
  }

  async selectAttachments(event: Event) {
    const input = event.target as HTMLInputElement;
    const conversation = this.selected();
    const files = Array.from(input.files || []);
    if (!conversation || !files.length) return;
    try {
      const uploaded = await this.api.uploadAttachments(conversation.id, files);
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
    const conversation = this.selected();
    const content = this.draft.trim();
    const keys = this.pendingAttachments().map(attachment => attachment.key);
    if (!conversation || (!content && !keys.length) || this.sending()) return;
    this.sending.set(true);
    try {
      const sent = await this.api.send(conversation.id, content, keys);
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
