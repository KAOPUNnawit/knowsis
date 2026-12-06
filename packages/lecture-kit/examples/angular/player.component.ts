import { type AfterViewInit, CUSTOM_ELEMENTS_SCHEMA, Component, type ElementRef, type OnDestroy, ViewChild, signal } from '@angular/core';
import { type LectureFormat, type LecturePlayer, videoJsPlayer } from '@knowsis/lecture-kit';
import videojs from 'video.js';
import 'video.js/dist/video-js.css';
import sample from '../html/lecture.json';

@Component({
  selector: 'app-player',
  // Lets the template use the Lecture Kit's elements and set their properties.
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <div><video #video class="video-js" playsinline></video></div>
    <h2>Chapters</h2>
    <knowsis-chapters [lecture]="lecture" [player]="player()"></knowsis-chapters>
    <h2>Summary</h2>
    <knowsis-summary [lecture]="lecture" [player]="player()"></knowsis-summary>
    <h2>Quiz</h2>
    <knowsis-quiz [lecture]="lecture" [player]="player()"></knowsis-quiz>
    <h2>Transcript</h2>
    <knowsis-transcript [lecture]="lecture" [player]="player()"></knowsis-transcript>
  `,
})
export class PlayerComponent implements AfterViewInit, OnDestroy {
  @ViewChild('video') video!: ElementRef<HTMLVideoElement>;
  // Put your lecture's Lecture Format file and its video here.
  lecture = sample as LectureFormat;
  src = { src: 'lecture.mp4', type: 'video/mp4' };
  player = signal<LecturePlayer | undefined>(undefined);
  private videoJs?: ReturnType<typeof videojs>;

  ngAfterViewInit() {
    this.videoJs = videojs(this.video.nativeElement, { controls: true, fluid: true, sources: [this.src] });
    this.player.set(videoJsPlayer(this.videoJs));
  }

  ngOnDestroy() {
    this.videoJs?.dispose();
  }
}
