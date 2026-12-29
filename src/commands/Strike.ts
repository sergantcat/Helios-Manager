import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  ContainerBuilder,
  SeparatorSpacingSize,
  SeparatorBuilder,
  Colors,
  MessageFlags,
  AutocompleteInteraction,
  PermissionFlagsBits,
  TextDisplayComponent,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ActionRow,
} from "discord.js";
import type { ButtonInteraction } from "discord.js";

import { db } from "../db.js";

import { randomUUID } from "node:crypto";

type PendingStrike = {
  userId: string;
  reason: string;
  strikeId: string;
  moderatorId: string;
  expiresAt: number;
};

const pendingStrikes = new Map<string, PendingStrike>();

export const data = new SlashCommandBuilder()
  .setName("strike")
  .setDescription("Strike Commands")
  .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
  .addSubcommand((sub) =>
    sub
      .setName("issue")
      .setDescription("Issues a strike on a user")
      .addUserOption((o) =>
        o.setName("user").setDescription("User to strike").setRequired(true),
      )
      .addStringOption((o) =>
        o
          .setName("reason")
          .setDescription("Reason for the Strike")
          .setRequired(true),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName("fetch")
      .setDescription("Fetches strikes from the Database")
      .addUserOption((o) =>
        o
          .setName("user")
          .setDescription("User to Fetch the strikes")
          .setRequired(false),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName("delete")
      .setDescription("Invalidates Strikes From a User")
      .addUserOption((o) =>
        o
          .setName("user")
          .setDescription("User to retrive the strikes")
          .setRequired(true),
      )
      .addStringOption((o) =>
        o
          .setName("strike")
          .setDescription("Strike to delete from the Databse")
          .setRequired(true)
          .setAutocomplete(true),
      )
      .addStringOption((o) =>
        o
          .setName("comment")
          .setDescription("Comment For the User")
          .setRequired(false),
      ),
  );

export async function autocomplete(
  interaction: AutocompleteInteraction,
): Promise<void> {
  const focused = interaction.options.getFocused(true);
  const userOption = interaction.options.get("user");
  const strikeOption = interaction.options.getString("strike");

  if (
    interaction.options.getSubcommand() !== "delete" ||
    focused.name !== "strike" ||
    !userOption
  ) {
    await interaction.respond([]);
    return;
  }

  let strikesQuery = db("strikes(new)")
    .select("id", "reason")
    .where({
      user: String(userOption.value),
      status: "active",
    })
    .orderBy("issued_at", "desc")
    .limit(25);

  const query = focused.value.trim();
  if (query) {
    strikesQuery = strikesQuery.andWhere("reason", "ilike", `%${query}%`);
  }

  const strikes = await strikesQuery;
  await interaction.respond(
    strikes
      .filter((strike) => strike.id && strike.reason)
      .map((strike) => {
        const reason = String(strike.reason).replace(/\s+/g, " ").trim();
        return {
          name: reason.length > 100 ? `${reason.slice(0, 97)}...` : reason,
          value: String(strike.id),
        };
      }),
  );
}

export async function execute(
  interaction: ChatInputCommandInteraction,
): Promise<void> {
  const sub = interaction.options.getSubcommand();

  const member = await interaction.guild!.members.fetch(interaction.user.id);

  if (!member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
    const container = new ContainerBuilder()
      .setAccentColor(Colors.Red)
      .addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent(
          "You do not have the required permission to use this command.",
        ),
      );

    await interaction.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
    return;
  }
  if (sub === "issue") {
    const user = interaction.options.getUser("user", true);
    const reason = interaction.options.getString("reason", true);
    const StrikeId = randomUUID();
    if (interaction.user.id === user.id) {
      const container = new ContainerBuilder()
        .setAccentColor(Colors.Red)
        .addTextDisplayComponents((textDisplay) =>
          textDisplay.setContent("You cannot Strike yourself."),
        );

      await interaction.reply({
        components: [container],
        flags: MessageFlags.IsComponentsV2,
      });
      return;
    }

    const token = randomUUID();
    pendingStrikes.set(token, {
      userId: user.id,
      reason,
      strikeId: StrikeId,
      moderatorId: interaction.user.id,
      expiresAt: Date.now() + 5 * 60 * 1000,
    });

    const confirmcontainer = new ContainerBuilder()
      .setAccentColor(Colors.Red)
      .addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent("# Are You Sure?"),
      )
      .addSeparatorComponents((separator) =>
        separator.setDivider(true).setSpacing(SeparatorSpacingSize.Large),
      )
      .addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent("Do you Really Want to Issue This Strike ? "),
      )
      .addActionRowComponents(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`strike:confirm:${token}`)
            .setLabel("Confirm")
            .setStyle(ButtonStyle.Success),

          new ButtonBuilder()
            .setCustomId(`strike:cancel:${token}`)
            .setLabel("Cancel")
            .setStyle(ButtonStyle.Danger),
        ),
      );

    await interaction.reply({
      components: [confirmcontainer],
      flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
    });
    return;
  }
  if (sub === "fetch") {
    const user = interaction.options.getUser("user") ?? interaction.user;
    const strikes = await db("strikes(new)")
      .select("id", "reason", "moderator", "issued_at", "status")
      .where({ user: user.id })
      .orderBy("issued_at", "desc")
      .limit(16);

    if (strikes.length === 0) {
      const container = new ContainerBuilder()
        .setAccentColor(Colors.Grey)
        .addTextDisplayComponents((textDisplay) =>
          textDisplay.setContent(`Record Is Empty For ${user.tag}.`),
        );

      await interaction.reply({
        components: [container],
        flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
      });
      return;
    }

    const container = new ContainerBuilder()
      .setAccentColor(Colors.Red)
      .addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent(`## Strikes Record For <@${user.id}>`),
      )
      .addSeparatorComponents((separator) => separator.setDivider(true));

    strikes.slice(0, 15).forEach((strike, index) => {
      if (index > 0) {
        container.addSeparatorComponents((separator) =>
          separator.setDivider(true),
        );
      }

      const reason = String(strike.reason ?? "No reason recorded")
        .replace(/\s+/g, " ")
        .trim();
      const shortReason =
        reason.length > 120 ? `${reason.slice(0, 117)}...` : reason;
      const issuedAt = new Date(String(strike.issued_at)).toLocaleDateString();
      const moderator = strike.moderator ? `<@${strike.moderator}>` : "Unknown";

      container.addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent(
          `**${index + 1}. \`\`\`\ ${shortReason}\`\`\`\ **\nID: \`${strike.id}\` • Status: ${strike.status} • Moderator: ${moderator} • Issued: ${issuedAt}`,
        ),
      );
    });

    if (strikes.length > 15) {
      container.addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent("Showing the latest 15 strike records."),
      );
    }

    await interaction.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    });
  }
  if (sub === "delete") {
    const user = interaction.options.getUser("user", true);
    const strikeId = interaction.options.getString("strike", true);
    const comment = interaction.options.getString("comment");

    await db("strikes(new)")
      .where({
        id: strikeId,
        user: user.id,
        status: "active",
      })
      .delete();

    await db("punishments")
      .where({
        id: strikeId,
        user_id: user.id,
        status: "active",
      })
      .update({ status: "invalidated" });

    const strikeremovalcontainer = new ContainerBuilder()
      .setAccentColor(Colors.Green)
      .addTextDisplayComponents((TextDisplayComponent) =>
        TextDisplayComponent.setContent(
          "# A Strike has Been Deleted From Your Record",
        ),
      )
      .addSeparatorComponents((separator) =>
        separator.setDivider(true).setSpacing(SeparatorSpacingSize.Small),
      );
    if (comment) {
      strikeremovalcontainer.addTextDisplayComponents((TextDisplayComponent) =>
        TextDisplayComponent.setContent(` \`\`\`\ ${comment}\`\`\`\ `),
      );
    }
    strikeremovalcontainer
      .addSeparatorComponents((separator) =>
        separator.setDivider(true).setSpacing(SeparatorSpacingSize.Small),
      )
      .addTextDisplayComponents((TextDisplayComponent) =>
        TextDisplayComponent.setContent(
          `Strike ID :\`\`\`\ ${strikeId}\`\`\`\ `,
        ),
      )
      .addSeparatorComponents((separator) =>
        separator.setDivider(true).setSpacing(SeparatorSpacingSize.Small),
      )
      .addTextDisplayComponents((TextDisplayComponent) =>
        TextDisplayComponent.setContent(`${interaction.client.user.username}`),
      );

    const container = new ContainerBuilder()
      .setAccentColor(Colors.Green)
      .addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent(
          `### Succesfully Removed a Strike Record from the ${user}.\n Strike ID : \`\`\`\ ${strikeId}\`\`\`\ `,
        ),
      );

    await interaction.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    });
    await user.send({
      components: [strikeremovalcontainer],
      flags: MessageFlags.IsComponentsV2,
    });
  }
}

export async function handleStrikeButton(
  interaction: ButtonInteraction,
): Promise<void> {
  const [, action, token] = interaction.customId.split(":");

  if (!token || (action !== "confirm" && action !== "cancel")) {
    await interaction.reply({
      content: "This strike button is invalid.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const pending = pendingStrikes.get(token);

  if (!pending || Date.now() > pending.expiresAt) {
    pendingStrikes.delete(token);

    const expiredContainer = new ContainerBuilder()
      .setAccentColor(Colors.Red)
      .addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent("This strike confirmation has expired."),
      );

    await interaction.update({ components: [expiredContainer] });
    return;
  }

  if (interaction.user.id !== pending.moderatorId) {
    await interaction.reply({
      content: "Only the moderator who started this confirmation can use it.",
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (action === "cancel") {
    pendingStrikes.delete(token);

    const cancelledContainer = new ContainerBuilder()
      .setAccentColor(Colors.Grey)
      .addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent("Strike cancelled."),
      );

    await interaction.update({ components: [cancelledContainer] });
    return;
  }

  const issuedAt = new Date();

  await db.transaction(async (trx) => {
    await trx("strikes(new)").insert({
      id: pending.strikeId,
      user: pending.userId,
      moderator: pending.moderatorId,
      reason: pending.reason,
      issued_at: issuedAt,
      status: "active",
    });

    await trx("punishments").insert({
      id: pending.strikeId,
      user_id: pending.userId,
      type: "Strike",
      reason: pending.reason,
      issued_by: pending.moderatorId,
      issued_at: issuedAt,
      status: "active",
    });
  });

  pendingStrikes.delete(token);

  let dmSent = true;

  try {
    const user = await interaction.client.users.fetch(pending.userId);
    const strikeContainer = new ContainerBuilder()
      .setAccentColor(Colors.DarkRed)
      .addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent("# You have Received a Strike"),
      )
      .addSeparatorComponents((separator) =>
        separator.setDivider(true).setSpacing(SeparatorSpacingSize.Large),
      )
      .addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent(
          "You can appeal your strike in our [Internal Affairs Department](https://discord.gg/QbbNYuCw2W).",
        ),
      )
      .addSeparatorComponents((separator) =>
        separator.setDivider(true).setSpacing(SeparatorSpacingSize.Large),
      )
      .addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent(`Reason: ${pending.reason}`),
      )
      .addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent(`Strike ID: ${pending.strikeId}`),
      )
      .addTextDisplayComponents((textDisplay) =>
        textDisplay.setContent(
          interaction.client.user?.username ?? "Moderation",
        ),
      );

    await user.send({
      components: [strikeContainer],
      flags: MessageFlags.IsComponentsV2,
    });
  } catch (error) {
    dmSent = false;
    console.error("Strike was recorded, but the DM could not be sent:", error);
  }

  const resultContainer = new ContainerBuilder()
    .setAccentColor(dmSent ? Colors.DarkGreen : Colors.Red)
    .addTextDisplayComponents((textDisplay) =>
      textDisplay.setContent(
        dmSent
          ? `Strike recorded for <@${pending.userId}>. ID: ${pending.strikeId}`
          : `Strike recorded for <@${pending.userId}>, but the DM could not be delivered. ID: ${pending.strikeId}`,
      ),
    );

  await interaction.update({
    components: [resultContainer],
    allowedMentions: { parse: [] },
  });
}
