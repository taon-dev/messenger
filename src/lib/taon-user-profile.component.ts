//#region imports
import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Translation } from '@taon-dev/i18n/src';
import { Taon } from 'taon/src';
//#endregion

export interface TaonUserProfileData {
  username?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  telephone?: string | null;
  role?: string | null;
}

@Component({
  selector: 'taon-user-profile',
  standalone: true,
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    MatSnackBarModule,
    MatTooltipModule,
  ],
  templateUrl: './taon-user-profile.component.html',
  styleUrl: './taon-user-profile.component.scss',
})
export class TaonUserProfileDialogComponent {
  private readonly translation = Translation.for(
    Taon.__FILE_RELATIVE_PATH,
    Taon.LANG_IMPORT_MAP,
  );

  readonly t = this.translation.for(this);

  readonly data = inject<TaonUserProfileData>(MAT_DIALOG_DATA);

  private readonly dialogRef = inject(
    MatDialogRef<TaonUserProfileDialogComponent>,
  );

  private readonly snackBar = inject(MatSnackBar);

  get fullName(): string {
    return [this.data.firstName, this.data.lastName].filter(Boolean).join(' ');
  }

  get initials(): string {
    const value =
      this.fullName || this.data.username || this.t.gettext('Unknown');
    return value
      .split(/\s+/)
      .map(part => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
  }

  async copy(value: string, label: string) {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    this.snackBar.open(
      this.t.gettext('[[ label ]] copied', { label }),
      this.t.gettext('Close'),
      { duration: 2500 },
    );
  }

  async copyAll() {
    const lines = [
      [this.t.gettext('Username'), this.data.username],
      [this.t.gettext('Name'), this.fullName],
      [this.t.gettext('Email'), this.data.email],
      [this.t.gettext('Telephone'), this.data.telephone],
      [this.t.gettext('Role'), this.data.role],
    ]
      .filter(([, value]) => !!value)
      .map(([label, value]) => `${label}: ${value}`);
    await navigator.clipboard.writeText(lines.join('\n'));
    this.snackBar.open(
      this.t.gettext('Profile data copied'),
      this.t.gettext('Close'),
      { duration: 2500 },
    );
  }

  close() {
    this.dialogRef.close();
  }
}
