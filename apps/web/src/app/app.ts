import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import type { HealthResponse } from '@oht/shared';

@Component({
  imports: [RouterOutlet],
  selector: 'oht-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  // Solo confirma que @oht/shared compila en Angular; la web aún no llama a la API.
  protected readonly apiStatus: HealthResponse['status'] | null = null;
}
