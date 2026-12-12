alter table public.tasting_audio
    drop constraint tasting_audio_commentary_check,
    add constraint tasting_audio_commentary_check check (char_length(commentary) > 0);
