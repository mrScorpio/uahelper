package tgbot

import (
	"bytes"
	"context"
	"fmt"

	"github.com/go-telegram/bot"
	"github.com/go-telegram/bot/models"
)

type TgBot struct {
	B *bot.Bot
	//	cfg *configs.Config
	ctx context.Context
}

func NewBot(ctx context.Context, token string, dontstart bool) (*TgBot, error) {
	if dontstart {
		return nil, nil
	}
	botOpts := []bot.Option{
		bot.WithDefaultHandler(handler),
	}

	b, err := bot.New(token, botOpts...)
	if err != nil {
		return nil, err
	}
	go b.Start(ctx)
	return &TgBot{b, ctx}, nil
}

func (mybot *TgBot) SendTxt(txt string, chatId string) error {
	_, err := mybot.B.SendMessage(mybot.ctx, &bot.SendMessageParams{ChatID: chatId, Text: txt})
	if err != nil {
		return err
	}
	return nil
}

func (mybot *TgBot) SendArh(buf *bytes.Buffer, filename string, chatId string) error {
	if buf == nil {
		return fmt.Errorf("buf is nil, nothing to send by tgbot")
	}
	prms := &bot.SendDocumentParams{
		ChatID:   chatId,
		Document: &models.InputFileUpload{Filename: filename, Data: bytes.NewReader(buf.Bytes())},
	}
	_, err := mybot.B.SendDocument(mybot.ctx, prms)

	if err != nil {
		return err
	}
	return nil
}

func handler(ctx context.Context, b *bot.Bot, update *models.Update) {
	if update.Message != nil {
		myChat := update.Message.Chat.ID
		if update.Message.Text == "id" {
			b.SendMessage(ctx, &bot.SendMessageParams{
				ChatID: myChat,
				Text:   fmt.Sprint("ID твоего чата:", myChat),
			})
		}
	}

}
