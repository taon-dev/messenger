//#region imports
import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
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
  imports: [MatDialogModule, MatButtonModule, MatIconModule, MatSnackBarModule, MatTooltipModule],
  templateUrl: './taon-user-profile.component.html',
  styleUrl: './taon-user-profile.component.scss',
})
export class TaonUserProfileDialogComponent {
  readonly data = inject<TaonUserProfileData>(MAT_DIALOG_DATA);

  private readonly dialogRef = inject(MatDialogRef<TaonUserProfileDialogComponent>);

  private readonly snackBar = inject(MatSnackBar);

  get fullName(): string {
    return [this.data.firstName, this.data.lastName].filter(Boolean).join(' ');
  }

  get initials(): string {
    const value = this.fullName || this.data.username || 'Unknown';
    return value.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase();
  }

  async copy(value: string, label: string) {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    this.snackBar.open(`${label} copied`, 'Close', { duration: 2500 });
  }

  async copyAll() {
    const lines = [
      ['Username', this.data.username],
      ['Name', this.fullName],
      ['Email', this.data.email],
      ['Telephone', this.data.telephone],
      ['Role', this.data.role],
    ].filter(([, value]) => !!value).map(([label, value]) => `${label}: ${value}`);
    await navigator.clipboard.writeText(lines.join('\n'));
    this.snackBar.open('Profile data copied', 'Close', { duration: 2500 });
  }

  close() {
    this.dialogRef.close();
  }
}
