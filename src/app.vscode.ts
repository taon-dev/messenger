//#region imports
import { Translation } from '@taon-dev/i18n/src';
import { Taon } from 'taon/src';
import { Utils } from 'tnp-core/src';
import { CommandType, executeCommand } from 'tnp-helpers/src';
import type { ExtensionContext } from 'vscode';
//#endregion

const t = Translation.for(Taon.__FILE_RELATIVE_PATH, Taon.LANG_IMPORT_MAP);
const group = t.gettext('Messenger CLI essentials');

export const commands: CommandType[] = (
  [
    {
      title: t.gettext('hello world Messenger'),
      exec: ({ vscode }) => {
        vscode.window.showInformationMessage(
          t.gettext('Hello World! Messenger'),
        );
      },
    },
    {
      title: t.gettext('hey Messenger! show platform'),
      exec: ({ vscode }) => {
        vscode.window.showInformationMessage(
          t.gettext('Messenger platform is [[ platform ]]', {
            platform: process.platform,
          }),
        );
      },
    },
  ] as CommandType[]
).map(c => {
  if (!c.group) {
    c.group = group;
  }
  if (!c.command) {
    c.command = `extension.${Utils.camelize(c.group ?? 'ROOT')}.${Utils.camelize(c.title)}`;
  }
  return c;
});

export function activate(context: ExtensionContext): void {
  for (let index = 0; index < commands.length; index++) {
    const {
      title = '',
      command = '',
      exec = '',
      options,
      isDefaultBuildCommand,
    } = commands[index];
    const sub = executeCommand(
      title,
      command,
      exec,
      options,
      isDefaultBuildCommand,
      context,
    );
    if (sub) {
      context.subscriptions.push(sub);
    }
  }
}

export function deactivate(): void {}

export default { commands };
