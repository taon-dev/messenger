//#region imports
import {
  TaonAuthContextRepository,
  TaonSessionCoreGroups,
  TaonSessionRepository,
  TaonSessionUserEntity,
  TaonSessionUserIdentityEntity,
} from '@taon-dev/session/src';
import {
  Body,
  GET,
  POST,
  Query,
  Taon,
  TaonBaseCrudController,
  TaonController,
  HttpStatusEnum,
  getStatusCode,
  Models,
} from 'taon/src';

import { TaonDirectConversationReadStateEntity } from './taon-direct-conversation-read-state.entity';
import { TaonDirectConversationEntity } from './taon-direct-conversation.entity';
import { TaonDirectMessageAttachmentEntity } from './taon-direct-message-attachment.entity';
import { TaonDirectMessageEntity } from './taon-direct-message.entity';
//#endregion

interface SendMessageInput {
  conversationId?: number;
  content?: string;
  attachmentKeys?: string[];
  clientRequestId?: string;
}

@TaonController<TaonMessengerController>({
  className: 'TaonMessengerController',
  allowedMethods: [
    'conversation',
    'messages',
    'send',
    'markRead',
    'conversations',
    'markUnread',
    'unreadCount',
    'userProfile',
  ],
})
export class TaonMessengerController extends TaonBaseCrudController<TaonDirectMessageEntity> {
  entityClassResolveFn = () => TaonDirectMessageEntity;

  private readonly session = this.inject(TaonSessionRepository);

  private readonly auth = this.inject(TaonAuthContextRepository);

  //#region methods / repository
  private repository<T>(entity: new () => T) {
    return this.ctx.connection.manager.getRepository(entity as any);
  }
  //#endregion

  //#region methods / user
  private async user(
    req: Models.TaonCtrlBeforeEachRequestParams<TaonMessengerController>['req'],
  ) {
    //#region @backendFunc
    await this.session.throwIfNotAuthenticated({ req });
    const context = await this.auth.getContext(req.userId, req.sessionId);
    return {
      id: Number(req.userId),
      isAdmin:
        !!context?.isSuperUser ||
        !!context?.isInGroup(TaonSessionCoreGroups.Administrator),
    };
    //#endregion
  }
  //#endregion

  //#region methods / actor
  private async actorInfo(userId: number) {
    const user = await this.repository(TaonSessionUserEntity).findOne({
      where: { id: userId as any },
    });
    if (!user) return { senderName: null, senderRole: null };
    return {
      senderName:
        [user.firstName, user.lastName].filter(Boolean).join(' ') ||
        user.username ||
        null,
      username: user.username || null,
    };
  }
  //#endregion

  //#region methods / conversation
  @GET()
  conversation(): Taon.Response<TaonDirectConversationEntity> {
    //#region @websqlFunc
    return async (req, res, { t }) => {
      const current = await this.user(req);
      if (current.isAdmin) {
        Taon.error({
          status: getStatusCode(HttpStatusEnum.FORBIDDEN),
          message: t.gettext(
            'Administrators must select a client conversation.',
          ),
        });
      }
      const conversationRepo = this.repository(TaonDirectConversationEntity);
      let conversation = await conversationRepo.findOne({
        where: { clientId: current.id },
      });
      if (!conversation) {
        conversation = await conversationRepo.save(
          conversationRepo.create({
            clientId: current.id,
            lastMessageCursor: 0,
          }),
        );
      }
      return conversation as any;
    };
    //#endregion
  }
  //#endregion

  //#region methods / conversations
  @GET()
  conversations(): Taon.Response<TaonDirectConversationEntity[]> {
    //#region @websqlFunc
    return async (req, res, { t }) => {
      const current = await this.user(req);
      if (!current.isAdmin)
        Taon.error({
          status: getStatusCode(HttpStatusEnum.FORBIDDEN),
          message: t.gettext('Administrator access required.'),
        });
      const conversations = await this.repository(
        TaonDirectConversationEntity,
      ).find({
        order: { updatedAt: 'DESC' },
      });
      const result: any[] = [];
      for (const conversation of conversations as any[]) {
        const client = await this.actorInfo(conversation.clientId);
        const latest = await this.repository(TaonDirectMessageEntity)
          .createQueryBuilder('message')
          .where('message.conversationId = :conversationId', {
            conversationId: conversation.id,
          })
          .andWhere('message.deletedAt IS NULL')
          .orderBy('message.cursor', 'DESC')
          .getOne();
        const readState = await this.repository(
          TaonDirectConversationReadStateEntity,
        ).findOne({
          where: {
            conversationId: conversation.id,
            participantId: Number(req.userId),
          },
        });
        const unread =
          !!readState?.manualUnread ||
          (!!latest &&
            latest.cursor > (readState?.readCursor || 0) &&
            latest.senderId !== Number(req.userId));
        result.push({
          ...conversation,
          clientName: client.senderName,
          clientUsername: client.username,
          lastMessagePreview: latest?.content || null,
          unread,
        });
      }
      return result as any;
    };
    //#endregion
  }
  //#endregion

  //#region methods / messages
  @GET()
  messages(
    @Query('conversationId') conversationId?: number,
    @Query('afterCursor') afterCursor?: number,
  ): Taon.Response<TaonDirectMessageEntity[]> {
    //#region @websqlFunc
    return async (req, res, { t }) => {
      const current = await this.user(req);
      const conversation = await this.authorizedConversation(
        Number(conversationId),
        current.id,
        current.isAdmin,
        t,
      );
      const cursor = Number(afterCursor) || 0;
      const messages = await this.repository(TaonDirectMessageEntity)
        .createQueryBuilder('message')
        .where('message.conversationId = :conversationId', {
          conversationId: conversation.id,
        })
        .andWhere('message.cursor > :cursor', { cursor })
        .andWhere('message.deletedAt IS NULL')
        .orderBy('message.cursor', 'ASC')
        .getMany();
      const attachmentRepo = this.repository(TaonDirectMessageAttachmentEntity);
      const result: any[] = [];
      for (const message of messages) {
        const attachments = await attachmentRepo.find({
          where: { messageId: message.id },
        });
        const actor = await this.actorInfo(message.senderId);
        result.push({
          ...message,
          attachments,
          senderName: actor.senderName,
          senderRole: actor.senderRole,
          senderUsername: actor.username,
        });
      }
      return result as any;
    };
    //#endregion
  }
  //#endregion

  //#region methods / user profile
  @GET()
  userProfile(
    @Query('userId') userId?: number,
    @Query('conversationId') conversationId?: number,
  ): Taon.Response<{
    username: string | null;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    telephone: string | null;
    role: 'client' | 'administrator';
  }> {
    //#region @websqlFunc
    return async (req, res, { t }) => {
      const current = await this.user(req);
      const conversation = await this.authorizedConversation(
        Number(conversationId),
        current.id,
        current.isAdmin,
        t,
      );
      const targetId = Number(userId);
      const isClient = targetId === conversation.clientId;
      const isSelf = targetId === current.id;
      if (!isClient && !isSelf) {
        const message = await this.repository(TaonDirectMessageEntity)
          .createQueryBuilder('message')
          .where('message.conversationId = :conversationId', {
            conversationId: conversation.id,
          })
          .andWhere('message.senderId = :targetId', { targetId })
          .getOne();
        if (!message)
          Taon.error({
            status: getStatusCode(HttpStatusEnum.FORBIDDEN),
            message: t.gettext('User profile access denied.'),
          });
      }
      const target = await this.repository(TaonSessionUserEntity).findOne({
        where: { id: targetId as any },
      });
      if (!target)
        Taon.error({
          status: getStatusCode(HttpStatusEnum.NOT_FOUND),
          message: t.gettext('User not found.'),
        });
      const mayViewPrivateDetails = (current.isAdmin && isClient) || isSelf;
      const identity = mayViewPrivateDetails
        ? await this.repository(TaonSessionUserIdentityEntity).findOne({
            where: { userId: targetId },
          })
        : null;
      return {
        username: target.username || null,
        firstName: target.firstName || null,
        lastName: target.lastName || null,
        email: identity?.email || null,
        telephone: mayViewPrivateDetails ? target.telephone || null : null,
        role: isClient ? 'client' : 'administrator',
      } as any;
    };
    //#endregion
  }
  //#endregion

  //#region methods / send
  @POST()
  send(
    @Body() input: SendMessageInput,
  ): Taon.Response<TaonDirectMessageEntity> {
    //#region @websqlFunc
    return async (req, res, { t }) => {
      const current = await this.user(req);
      let conversation: Partial<TaonDirectConversationEntity>;
      if (current.isAdmin) {
        if (!input.conversationId)
          Taon.error({
            status: getStatusCode(HttpStatusEnum.BAD_REQUEST),
            message: t.gettext('Conversation is required.'),
          });
        conversation = await this.authorizedConversation(
          Number(input.conversationId),
          current.id,
          true,
          t,
        );
      } else {
        const conversationRepo = this.repository(TaonDirectConversationEntity);
        conversation = await conversationRepo.findOne({
          where: { clientId: current.id },
        });
        if (!conversation) {
          conversation = await conversationRepo.save(
            conversationRepo.create({
              clientId: current.id,
              lastMessageCursor: 0,
            }),
          );
        }
      }
      const content = input.content?.trim() || null;
      const attachmentKeys = Array.from(
        new Set((input.attachmentKeys || []).filter(Boolean)),
      );
      if (!content && attachmentKeys.length === 0)
        Taon.error({
          status: getStatusCode(HttpStatusEnum.BAD_REQUEST),
          message: t.gettext('Message text or attachment is required.'),
        });

      const cursor = Number(conversation.lastMessageCursor || 0) + 1;
      conversation.lastMessageCursor = cursor;
      await this.repository(TaonDirectConversationEntity).save(conversation);
      const message = await this.repository(TaonDirectMessageEntity).save(
        this.repository(TaonDirectMessageEntity).create({
          conversationId: conversation.id,
          senderId: current.id,
          senderType: current.isAdmin ? 'administrator' : 'client',
          content,
          cursor,
          deletedAt: null,
        }),
      );
      if (attachmentKeys.length) {
        const attachmentRepo = this.repository(
          TaonDirectMessageAttachmentEntity,
        );
        const pending = await attachmentRepo.find({
          where: {
            conversationId: conversation.id,
            messageId: 0,
            uploadedBy: current.id,
          },
        });
        const allowed = new Set(
          pending.map((attachment: any) => attachment.storageKey),
        );
        for (const key of attachmentKeys) {
          if (!allowed.has(key)) {
            Taon.error({
              status: getStatusCode(HttpStatusEnum.FORBIDDEN),
              message: t.gettext('Attachment ownership denied.'),
            });
          }
        }
        await Promise.all(
          pending
            .filter((attachment: any) =>
              attachmentKeys.includes(attachment.storageKey),
            )
            .map((attachment: any) =>
              attachmentRepo.save({ ...attachment, messageId: message.id }),
            ),
        );
      }
      const actor = await this.actorInfo(message.senderId);
      return {
        ...message,
        senderName: actor.senderName,
        senderRole: actor.senderRole,
        senderUsername: actor.username,
      } as any;
    };
    //#endregion
  }
  //#endregion

  //#region methods / mark read
  @POST()
  markRead(
    @Query('conversationId') conversationId: number,
    @Query('readCursor') readCursor?: number,
  ): Taon.Response<boolean> {
    //#region @websqlFunc
    return async (req, res, { t }) => {
      const current = await this.user(req);
      const conversation = await this.authorizedConversation(
        Number(conversationId),
        current.id,
        current.isAdmin,
        t,
      );
      const readRepo = this.repository(TaonDirectConversationReadStateEntity);
      let state = await readRepo.findOne({
        where: { conversationId: conversation.id, participantId: current.id },
      });
      if (!state) {
        state = readRepo.create({
          conversationId: conversation.id,
          participantId: current.id,
          readCursor: Math.min(
            Number(readCursor) || 0,
            conversation.lastMessageCursor || 0,
          ),
          manualUnread: false,
        });
      } else {
        state.readCursor = Math.max(
          state.readCursor || 0,
          Math.min(
            Number(readCursor) || 0,
            conversation.lastMessageCursor || 0,
          ),
        );
        state.manualUnread = false;
      }
      await readRepo.save(state);
      return true;
    };
    //#endregion
  }
  //#endregion

  //#region methods / mark unread
  @POST()
  markUnread(
    @Query('conversationId') conversationId: number,
  ): Taon.Response<boolean> {
    //#region @websqlFunc
    return async (req, res, { t }) => {
      const current = await this.user(req);
      const conversation = await this.authorizedConversation(
        Number(conversationId),
        current.id,
        current.isAdmin,
        t,
      );
      const readRepo = this.repository(TaonDirectConversationReadStateEntity);
      let state = await readRepo.findOne({
        where: { conversationId: conversation.id, participantId: current.id },
      });
      if (!state) {
        state = readRepo.create({
          conversationId: conversation.id,
          participantId: current.id,
          readCursor: conversation.lastMessageCursor || 0,
          manualUnread: true,
        });
      } else {
        state.manualUnread = true;
      }
      await readRepo.save(state);
      return true;
    };
    //#endregion
  }
  //#endregion

  //#region methods / unread count
  @GET()
  unreadCount(): Taon.Response<number> {
    //#region @websqlFunc
    return async (req, res, { t }) => {
      const current = await this.user(req);
      let conversations = [] as TaonDirectConversationEntity[];
      if (current.isAdmin) {
        conversations = (await this.repository(
          TaonDirectConversationEntity,
        ).find()) as any;
      } else {
        const conversation = (await this.repository(
          TaonDirectConversationEntity,
        ).findOne({
          where: { clientId: current.id },
        })) as any;
        if (conversation) conversations = [conversation];
      }
      let unread = 0;
      const readRepo = this.repository(TaonDirectConversationReadStateEntity);
      for (const conversation of conversations) {
        const state = await readRepo.findOne({
          where: { conversationId: conversation.id, participantId: current.id },
        });
        if (state?.manualUnread) {
          unread++;
          continue;
        }
        const readCursor = state?.readCursor || 0;
        if (conversation.lastMessageCursor > readCursor) {
          const latest = await this.repository(TaonDirectMessageEntity)
            .createQueryBuilder('message')
            .where('message.conversationId = :conversationId', {
              conversationId: conversation.id,
            })
            .andWhere('message.deletedAt IS NULL')
            .orderBy('message.cursor', 'DESC')
            .getOne();
          if (!latest || latest.senderId !== current.id) unread++;
        }
      }
      return unread as any;
    };
    //#endregion
  }
  //#endregion

  //#region methods / authorized conversation
  private async authorizedConversation(
    conversationId: number,
    userId: number,
    isAdmin: boolean,
    t: any,
  ) {
    if (!conversationId)
      Taon.error({
        status: getStatusCode(HttpStatusEnum.BAD_REQUEST),
        message: t.gettext('Conversation is required.'),
      });
    const conversation = await this.repository(
      TaonDirectConversationEntity,
    ).findOne({
      where: { id: conversationId },
    });
    if (!conversation)
      Taon.error({
        status: getStatusCode(HttpStatusEnum.NOT_FOUND),
        message: t.gettext('Conversation not found.'),
      });
    if (!isAdmin && conversation.clientId !== userId) {
      Taon.error({
        status: getStatusCode(HttpStatusEnum.FORBIDDEN),
        message: t.gettext('Conversation access denied.'),
      });
    }
    return conversation;
  }
  //#endregion
}
