import {
  ActionRowBuilder,
  Events,
  FileUploadBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  LabelBuilder,
  ContainerBuilder,
  Colors,
  TextDisplayBuilder,
  TextDisplayComponent,
  SeparatorComponent,
  SeparatorSpacingSize,
  MediaGalleryBuilder,
} from "discord.js";
import type { ButtonInteraction, Interaction } from "discord.js";
import { handleApplicationInteractions } from "../commands/Affiliation.js";
import { handleRpsButton } from "../commands/Rps.js";
import { handleStrikeButton } from "../commands/Strike.js";
import { error } from "node:console";

type ButtonHandler = (interaction: ButtonInteraction) => Promise<void> | void;

const AFFILIATION_MODAL_ID = "affiliation:application";

const buttonHandlers: Record<string, ButtonHandler> = {
  "affiliation:apply": async (interaction) => {
    const modal = new ModalBuilder()
      .setCustomId(AFFILIATION_MODAL_ID)
      .setTitle("Affiliation Application")
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId("organization")
            .setLabel("Group or organization name")
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(100),
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId("reason")
            .setLabel("Why do you want to affiliate?")
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(1000),
        ),
      );

    await interaction.showModal(modal);
  },
  dev_work_btn: async (interaction) => {
    const fileupload = new FileUploadBuilder()
      .setCustomId("files")
      .setMinValues(1)
      .setMaxValues(5)
      .setRequired(true)
      .setFileTypes("image", "video");

    const modal = new ModalBuilder()
      .setCustomId("dev_modal")
      .setTitle("Developer Activity Evidence Submission Form")
      .addLabelComponents(
        new LabelBuilder().setLabel("Files").setFileUploadComponent(fileupload),
      )
      .addTextDisplayComponents((TextDisplayComponent) =>
        TextDisplayComponent.setContent(
          "Guidelines:\n1. Only use __your work__ when submitting evidence.\n2. Use valid evidence, that being: Logs from series.hr with __your username__ visible. Videos and Screenshots are also permitted.",
        ),
      );

    await interaction.showModal(modal);
  },
};

export const name = Events.InteractionCreate;

export async function execute(interaction: Interaction): Promise<void> {
  if (interaction.isModalSubmit() && interaction.customId === "dev_modal") {
    const files = interaction.fields.getUploadedFiles("files", true);

    const container = new ContainerBuilder()
      .setAccentColor(Colors.Green)
      .addTextDisplayComponents((TextDisplayComponent) =>
        TextDisplayComponent.setContent(
          `## Activity Evidence Upload From <@${interaction.user.id}>`,
        ),
      )
      .addSeparatorComponents((SeparatorComponent) =>
        SeparatorComponent.setDivider(true).setSpacing(
          SeparatorSpacingSize.Small,
        ),
      );
    const gallery = new MediaGalleryBuilder();

    for (const file of files.values()) {
      gallery.addItems({
        media: { url: file.url },
      });
    }
    container
      .addMediaGalleryComponents(gallery)
      .addSeparatorComponents((SeparatorComponent) =>
        SeparatorComponent.setDivider(true).setSpacing(
          SeparatorSpacingSize.Small,
        ),
      )
      .addTextDisplayComponents((TextDisplayComponent) =>
        TextDisplayComponent.setContent(
          `${interaction.client.user.username} ● <t:${Math.floor(Date.now() / 1000)}:t>`,
        ),
      );
    const channelId = process.env.WORK_LOG_CHANNEL_ID;

    if (!channelId) {
      await interaction.reply({
        content: "Work Log Channel is not configured.",
        ephemeral: true,
      });
      return;
    }

    const channel = await interaction.client.channels.fetch(channelId);

    if (!channel || !channel.isTextBased() || !("send" in channel)) {
      await interaction.reply({
        content: "Work log channel not found or is not text-based.",
        ephemeral: true,
      });
      return;
    }

    await channel.send({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    });

    await interaction.reply({
      content: "Succesfully Submited Development Work Files.",
      ephemeral: true,
    });
  }

  if (
    (interaction.isButton() &&
      (interaction.customId === "app_apply" ||
        interaction.customId.startsWith("app_accept") ||
        interaction.customId.startsWith("app_deny"))) ||
    (interaction.isModalSubmit() &&
      (interaction.customId === "app_modal" ||
        interaction.customId.startsWith("app_deny_reason_modal")))
  ) {
    await handleApplicationInteractions(interaction);
    return;
  }

  if (
    interaction.isModalSubmit() &&
    interaction.customId === AFFILIATION_MODAL_ID
  ) {
    await interaction.reply({
      content:
        "Your answers were received by the bot, but they are not saved or forwarded because no submission destination is configured.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (!interaction.isButton()) return;

  if (interaction.customId.startsWith("strike:")) {
    await handleStrikeButton(interaction);
    return;
  }

  if (interaction.customId.startsWith("rps:")) {
    await handleRpsButton(interaction);
    return;
  }

  const handler = buttonHandlers[interaction.customId];

  if (!handler) {
    await interaction.reply({
      content: "This button is not recognized.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  try {
    await handler(interaction);
  } catch (error) {
    console.error(`Error handling button "${interaction.customId}":`, error);

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({
        content: "There was an error while handling that button.",
        flags: MessageFlags.Ephemeral,
      });
    } else {
      await interaction.reply({
        content: "There was an error while handling that button.",
        flags: MessageFlags.Ephemeral,
      });
    }
  }
}
