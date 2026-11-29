//#region imports
import { createContext, TaonBaseContext } from 'taon/src';

import { TaonDirectConversationReadStateEntity } from './taon-direct-conversation-read-state.entity';
import { TaonDirectConversationEntity } from './taon-direct-conversation.entity';
import { TaonDirectMessageAttachmentController } from './taon-direct-message-attachment.controller';
import { TaonDirectMessageAttachmentEntity } from './taon-direct-message-attachment.entity';
import { TaonDirectMessageEntity } from './taon-direct-message.entity';
import { TaonMessengerController } from './taon-messenger.controller';
//#endregion

export const TaonMessengerAbstractContext = createContext(() => ({
  contextName: 'TaonMessengerAbstractContext',
  abstract: true,
  contexts: { TaonBaseContext },
  entities: {
    TaonDirectConversationEntity,
    TaonDirectMessageEntity,
    TaonDirectMessageAttachmentEntity,
    TaonDirectConversationReadStateEntity,
  },
  controllers: {
    TaonMessengerController,
    TaonDirectMessageAttachmentController,
  },
}));
